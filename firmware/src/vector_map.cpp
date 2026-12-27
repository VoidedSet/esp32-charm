#include "fb.h"
#include "vector_map.h"

void drawMap(FrameBuf& fb, const uint8_t* data, uint8_t timeOfDay) {
  // Background, local roads, secondary roads, major roads.
  static constexpr uint32_t palettes[3][4] = {
    {0xE9E8DC, 0xB9C4B9, 0xFFFFFF, 0xF7B452},
    {0x403648, 0x63556B, 0xA98B97, 0xF8BE7C},
    {0x0F1928, 0x283F53, 0x53748E, 0x84CDDE},
  };
  uint16_t colors[4];
  for (int i = 0; i < 4; ++i) {
    uint32_t c = palettes[timeOfDay][i];
    colors[i] = fb.rgb(c >> 16, c >> 8, c);
  }
  fb.fillRect(0, 0, SCREEN, SCREEN, colors[0]);
  if (!data) {
    fb.drawText(CX, CY - 7, "WAITING", colors[3], 2);
    return;
  }

  // The sender has already projected the roads to screen coordinates.
  for (int road = 0; road < 3; ++road) {
    const uint8_t* p = data + 12;
    for (int i = 0; i < data[3]; ++i) {
      int kind = *p++, points = *p++;
      if (kind == road) {
        for (int j = 2; j < points * 2; j += 2) {
          fb.drawLine(p[j-2], p[j-1], p[j], p[j+1], colors[kind+1], 1 + 2 * kind);
        }
      }
      p += points * 2;
    }
  }
  const uint16_t white = fb.rgb(255, 255, 255);
  const uint16_t red = fb.rgb(231, 44, 58);
  if (data[2] & 1) {
    const float radians = ((data[4] | (data[5] << 8)) % 360) * 0.017453293f;
    const float dx = sinf(radians), dy = -cosf(radians);
    uint16_t pin = fb.rgb(data[8], data[9], data[10]);
    fb.fillTriangle(CX + 20*dx, CY + 20*dy, CX - 8*dy, CY + 8*dx,
                    CX + 8*dy, CY - 8*dx, pin);
    fb.disc(CX, CY, 9, white);
    fb.disc(CX, CY, 6, pin);
  } else {
    fb.fillRect(CX-44, CY-12, 88, 24, fb.rgb(28, 35, 46));
    fb.drawText(CX, CY-7, "NO FIX", white, 2);
  }
  if (data[2] & 2) {
    fb.fillRect(CX-24, 18, 48, 24, red);
    fb.drawText(CX, 23, "SOS", white, 2);
  }
}
