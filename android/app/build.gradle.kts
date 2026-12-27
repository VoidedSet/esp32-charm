import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import java.net.URI
import java.util.Base64

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val webAssets = layout.buildDirectory.dir("generated/charmAssets")
val syncWebAssets by tasks.registering(Sync::class) {
    val url = providers.environmentVariable("SUPABASE_URL").orNull.orEmpty().trim().trimEnd('/')
    val key = providers.environmentVariable("SUPABASE_ANON_KEY").orNull.orEmpty().trim()
    inputs.property("supabaseUrl", url)
    inputs.property("supabaseAnonKey", key)
    from("../../web") {
        include("*.html", "*.js", "*.css", "*.svg")
        into("web")
    }
    into(webAssets)
    val configFile = webAssets.get().file("web/env.json").asFile
    doLast {
        // APK assets are public. Never copy a developer's .env or env.json.
        val config = mutableMapOf<String, String>()
        if (url.isNotEmpty() || key.isNotEmpty()) {
            val publicOrigin = runCatching {
                val uri = URI(url)
                uri.scheme == "https" && uri.host != null && uri.userInfo == null &&
                    uri.path.isNullOrEmpty() && uri.query == null && uri.fragment == null
            }.getOrDefault(false)
            require(publicOrigin) { "Set SUPABASE_URL to the public project HTTPS origin." }
            val anonJwt = runCatching {
                val fields = key.split('.')
                val claims = JsonSlurper().parseText(Base64.getUrlDecoder().decode(fields[1]).decodeToString()) as Map<*, *>
                fields.size == 3 && claims["role"] == "anon"
            }.getOrDefault(false)
            require(anonJwt || key.matches(Regex("sb_publishable_[A-Za-z0-9_-]+"))) {
                "SUPABASE_ANON_KEY must be a public anon or publishable key."
            }
            config["supabaseUrl"] = url
            config["supabaseAnonKey"] = key
        }
        configFile.writeText(JsonOutput.toJson(config))
    }
}

tasks.named("preBuild") {
    dependsOn(syncWebAssets)
}

android {
    sourceSets.getByName("main").assets.setSrcDirs(listOf(webAssets))
    namespace = "com.kshayik.charm"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.kshayik.charm"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
