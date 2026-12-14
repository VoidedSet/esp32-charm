package com.kshayik.charm

import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class MediaSyncListenerService : NotificationListenerService() {

    private var sessionManager: MediaSessionManager? = null
    private var activeController: MediaController? = null
    private var lastKey: String = ""
    private var lastPlaying: Boolean = false
    private val mainHandler = Handler(Looper.getMainLooper())

    private val controllerCb = object : MediaController.Callback() {
        override fun onPlaybackStateChanged(state: PlaybackState?) {
            evaluateActiveSessions()
        }

        override fun onMetadataChanged(metadata: MediaMetadata?) {
            evaluateActiveSessions()
        }
    }

    private val sessionsListener = MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
        attachTopController(controllers)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        sessionManager = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
        val comp = ComponentName(this, MediaSyncListenerService::class.java)
        try {
            sessionManager?.addOnActiveSessionsChangedListener(sessionsListener, comp)
            attachTopController(sessionManager?.getActiveSessions(comp))
        } catch (_: SecurityException) {
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        instance = null
        activeController?.unregisterCallback(controllerCb)
        activeController = null
        try {
            sessionManager?.removeOnActiveSessionsChangedListener(sessionsListener)
        } catch (_: Throwable) {
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        // MediaSessionManager callbacks handle playback updates cleanly.
    }

    private fun attachTopController(controllers: List<MediaController>?) {
        val list = controllers.orEmpty()
        val chosen = list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list.firstOrNull()
        if (chosen?.sessionToken != activeController?.sessionToken) {
            activeController?.unregisterCallback(controllerCb)
            activeController = chosen
            activeController?.registerCallback(controllerCb, mainHandler)
        }
        evaluateActiveSessions()
    }

    private fun evaluateActiveSessions() {
        val comp = ComponentName(this, MediaSyncListenerService::class.java)
        val list = try {
            sessionManager?.getActiveSessions(comp).orEmpty()
        } catch (_: Throwable) {
            listOfNotNull(activeController)
        }
        val playingCtrl = list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
        val ctrl = playingCtrl ?: activeController ?: list.firstOrNull()
        val isPlaying = playingCtrl != null

        val ble = CharmBleManager.get(this)
        if (!ble.isConnected) return

        if (!isPlaying || ctrl == null) {
            if (lastPlaying) {
                lastPlaying = false
                ble.syncVinylMediaAsync(null, playing = false)
            }
            return
        }

        val meta = ctrl.metadata
        val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)
            ?: meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
            ?: "Now Playing"
        val artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST)
            ?: meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
            ?: ""
        val art: Bitmap? = meta?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
            ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_ART)
            ?: meta?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)

        val key = "$title|$artist|${art?.width ?: 0}x${art?.height ?: 0}"
        if (!lastPlaying || key != lastKey) {
            lastKey = key
            lastPlaying = true
            val assets = VinylImaging.buildAssets(title, artist, art)
            ble.syncVinylMediaAsync(assets, playing = true)
        }
    }

    companion object {
        @Volatile private var instance: MediaSyncListenerService? = null

        fun requestSync() {
            instance?.let { svc ->
                svc.mainHandler.post {
                    svc.lastKey = ""
                    svc.lastPlaying = false
                    svc.evaluateActiveSessions()
                }
            }
        }

        fun hasAccess(context: Context): Boolean {
            val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
            val target = ComponentName(context, MediaSyncListenerService::class.java).flattenToString()
            return flat.split(':').any { it.equals(target, ignoreCase = true) }
        }
    }
}
