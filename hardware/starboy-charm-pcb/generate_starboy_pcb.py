"""Generate KiCad 7+ schematic (.kicad_sch) and 2-layer PCB layout (.kicad_pcb)
for the Starboy Wearable Charm Interconnect PCB (38mm circular FR-4, Robu India 2-layer rules).
"""
import math
import uuid
from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent
OUT_DIR.mkdir(parents=True, exist_ok=True)


def uid() -> str:
    return str(uuid.uuid4())


# ==============================================================================
# 1. KiCad Schematic (.kicad_sch)
# ==============================================================================
def sym_pin(num: str, name: str, x: float, y: float, angle: int = 0, length: float = 2.54) -> str:
    return (
        f'      (pin passive line (at {x:.2f} {y:.2f} {angle}) (length {length})\n'
        f'        (name "{name}" (effects (font (size 1.27 1.27))))\n'
        f'        (number "{num}" (effects (font (size 1.27 1.27))))\n'
        f'      )'
    )


def build_lib_symbols() -> str:
    # XIAO ESP32-C3 (14-pin dual-row symbol)
    xiao_pins = []
    left_names = ["D0/GPIO2", "D1/GPIO3", "D2/GPIO4", "D3/GPIO5", "D4/GPIO6", "D5/GPIO7", "D6/GPIO21"]
    right_names = ["5V", "GND", "3V3", "D10/GPIO10", "D9/GPIO9", "D8/GPIO8", "D7/GPIO20"]
    for i, nm in enumerate(left_names):
        y = 7.62 - i * 2.54
        xiao_pins.append(sym_pin(str(i + 1), nm, -12.7, y, 0))
    for i, nm in enumerate(right_names):
        y = 7.62 - i * 2.54
        xiao_pins.append(sym_pin(str(14 - i), nm, 12.7, y, 180))

    def conn_symbol(lib_id: str, count: int, names: list[str]) -> str:
        pins = []
        top = (count - 1) * 1.27
        for i in range(count):
            y = top - i * 2.54
            pins.append(sym_pin(str(i + 1), names[i], -5.08, y, 0))
        h_top = top + 2.54
        h_bot = -top - 2.54
        return f"""    (symbol "{lib_id}" (in_bom yes) (on_board yes)
      (property "Reference" "J" (at 0 {h_top + 1.27:.2f} 0) (effects (font (size 1.27 1.27))))
      (property "Value" "{lib_id.split(':')[1]}" (at 0 {h_bot - 1.27:.2f} 0) (effects (font (size 1.27 1.27))))
      (symbol "{lib_id.split(':')[1]}_1_1"
        (rectangle (start -2.54 {h_top:.2f}) (end 2.54 {h_bot:.2f}) (stroke (width 0.254) (type default)) (fill (type background)))
{chr(10).join(pins)}
      )
    )"""

    return f"""  (lib_symbols
    (symbol "Charm:XIAO_ESP32C3" (in_bom yes) (on_board yes)
      (property "Reference" "U" (at 0 11.43 0) (effects (font (size 1.27 1.27))))
      (property "Value" "XIAO_ESP32C3" (at 0 -11.43 0) (effects (font (size 1.27 1.27))))
      (symbol "XIAO_ESP32C3_1_1"
        (rectangle (start -10.16 10.16) (end 10.16 -10.16) (stroke (width 0.254) (type default)) (fill (type background)))
{chr(10).join(xiao_pins)}
      )
    )
{conn_symbol("Charm:Conn_01x07", 7, ["VCC", "GND", "SCL", "SDA", "DC", "CS", "RST"])}
{conn_symbol("Charm:Conn_01x04_IMU", 4, ["VCC", "GND", "SDA", "SCL"])}
{conn_symbol("Charm:Conn_01x04_GPS", 4, ["VCC", "GND", "TX", "RX"])}
{conn_symbol("Charm:Conn_01x02", 2, ["+", "-"])}
    (symbol "Charm:R_0805" (in_bom yes) (on_board yes)
      (property "Reference" "R" (at 2.032 0 90) (effects (font (size 1.27 1.27))))
      (property "Value" "220k" (at -2.032 0 90) (effects (font (size 1.27 1.27))))
      (symbol "R_0805_1_1"
        (rectangle (start -1.016 -2.54) (end 1.016 2.54) (stroke (width 0.254) (type default)) (fill (type none)))
        (pin passive line (at 0 5.08 270) (length 2.54) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
        (pin passive line (at 0 -5.08 90) (length 2.54) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))
      )
    )
  )"""


def sch_symbol_inst(lib_id: str, ref: str, val: str, fp: str, x: float, y: float, pin_nums: list[str]) -> str:
    pins_txt = "\n".join(f'    (pin "{n}" (uuid "{uid()}"))' for n in pin_nums)
    return f"""  (symbol (lib_id "{lib_id}") (at {x:.2f} {y:.2f} 0) (unit 1)
    (in_bom yes) (on_board yes) (dnp no)
    (uuid "{uid()}")
    (property "Reference" "{ref}" (at {x:.2f} {y - 12.7:.2f} 0) (effects (font (size 1.27 1.27))))
    (property "Value" "{val}" (at {x:.2f} {y + 12.7:.2f} 0) (effects (font (size 1.27 1.27))))
    (property "Footprint" "{fp}" (at {x:.2f} {y:.2f} 0) (effects (font (size 1.27 1.27)) hide))
{pins_txt}
  )"""


def sch_label(name: str, x: float, y: float, angle: int = 0) -> str:
    return (
        f'  (label "{name}" (at {x:.2f} {y:.2f} {angle}) (fields_autoplaced)\n'
        f'    (effects (font (size 1.27 1.27)) (justify left bottom))\n'
        f'    (uuid "{uid()}")\n'
        f'  )'
    )


def sch_wire(x1: float, y1: float, x2: float, y2: float) -> str:
    return (
        f'  (wire (pts (xy {x1:.2f} {y1:.2f}) (xy {x2:.2f} {y2:.2f}))\n'
        f'    (stroke (width 0) (type default))\n'
        f'    (uuid "{uid()}")\n'
        f'  )'
    )


def build_schematic() -> str:
    parts = [
        f'(kicad_sch (version 20230121) (generator "starboy_pcb_gen")',
        f'  (uuid "{uid()}")',
        '  (paper "A4")',
        build_lib_symbols(),
    ]

    # U1: XIAO ESP32-C3 at (88.90, 96.52)
    ux, uy = 88.90, 96.52
    parts.append(sch_symbol_inst(
        "Charm:XIAO_ESP32C3", "U1", "XIAO_ESP32-C3",
        "Charm:Seeed_XIAO_ESP32C3", ux, uy, [str(i) for i in range(1, 15)]
    ))
    xiao_left_nets = ["BUZZER_P", "DISP_CS", "DISP_RST", "DISP_DC", "IMU_SDA", "IMU_SCL", "GPS_RX"]
    xiao_right_nets = ["", "GND", "3V3", "DISP_SDA", "", "DISP_SCL", "GPS_TX"]
    for i, net in enumerate(xiao_left_nets):
        py = uy - (7.62 - i * 2.54)
        px = ux - 12.7
        if net:
            parts.append(sch_wire(px, py, px - 7.62, py))
            parts.append(sch_label(net, px - 7.62, py, 180))
    for i, net in enumerate(xiao_right_nets):
        py = uy - (7.62 - i * 2.54)
        px = ux + 12.7
        if net:
            parts.append(sch_wire(px, py, px + 7.62, py))
            parts.append(sch_label(net, px + 7.62, py, 0))

    # J1: GC9A01 7-pin at (152.40, 76.20)
    j1x, j1y = 152.40, 76.20
    parts.append(sch_symbol_inst("Charm:Conn_01x07", "J1", "GC9A01_1.28", "Connector_PinHeader_2.54mm:PinHeader_1x07_P2.54mm_Vertical", j1x, j1y, [str(i) for i in range(1, 8)]))
    j1_nets = ["3V3", "GND", "DISP_SCL", "DISP_SDA", "DISP_DC", "DISP_CS", "DISP_RST"]
    for i, net in enumerate(j1_nets):
        py = j1y - (6 * 1.27 - i * 2.54)
        px = j1x - 5.08
        parts.append(sch_wire(px, py, px - 7.62, py))
        parts.append(sch_label(net, px - 7.62, py, 180))

    # J2: 6-Axis IMU at (152.40, 106.68)
    j2x, j2y = 152.40, 106.68
    parts.append(sch_symbol_inst("Charm:Conn_01x04_IMU", "J2", "IMU_LSM6DS3_MPU6050", "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical", j2x, j2y, ["1", "2", "3", "4"]))
    for i, net in enumerate(["3V3", "GND", "IMU_SDA", "IMU_SCL"]):
        py = j2y - (3 * 1.27 - i * 2.54)
        px = j2x - 5.08
        parts.append(sch_wire(px, py, px - 7.62, py))
        parts.append(sch_label(net, px - 7.62, py, 180))

    # J3: Optional GPS at (152.40, 132.08)
    j3x, j3y = 152.40, 132.08
    parts.append(sch_symbol_inst("Charm:Conn_01x04_GPS", "J3", "GPS_NEO_6M_8M", "Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical", j3x, j3y, ["1", "2", "3", "4"]))
    for i, net in enumerate(["3V3", "GND", "GPS_TX", "GPS_RX"]):
        py = j3y - (3 * 1.27 - i * 2.54)
        px = j3x - 5.08
        parts.append(sch_wire(px, py, px - 7.62, py))
        parts.append(sch_label(net, px - 7.62, py, 180))

    # BZ1: Optional 5mm Passive Piezo Buzzer at (88.90, 137.16)
    bzx, bzy = 88.90, 137.16
    parts.append(sch_symbol_inst("Charm:Conn_01x02", "BZ1", "Piezo_Buzzer_5mm", "Buzzer_Beeper:Buzzer_12x9.5RM5.0", bzx, bzy, ["1", "2"]))
    parts.append(sch_wire(bzx - 5.08, bzy - 1.27, bzx - 12.70, bzy - 1.27))
    parts.append(sch_label("BUZZER_P", bzx - 12.70, bzy - 1.27, 180))
    parts.append(sch_wire(bzx - 5.08, bzy + 1.27, bzx - 12.70, bzy + 1.27))
    parts.append(sch_label("GND", bzx - 12.70, bzy + 1.27, 180))

    # J4: LiPo 502030 Battery Pads at (198.12, 83.82)
    j4x, j4y = 198.12, 83.82
    parts.append(sch_symbol_inst("Charm:Conn_01x02", "J4", "LiPo_3.7V_502030", "Connector_PinHeader_2.54mm:PinHeader_1x02_P2.54mm_Vertical", j4x, j4y, ["1", "2"]))
    parts.append(sch_wire(j4x - 5.08, j4y - 1.27, j4x - 12.70, j4y - 1.27))
    parts.append(sch_label("BAT+", j4x - 12.70, j4y - 1.27, 180))
    parts.append(sch_wire(j4x - 5.08, j4y + 1.27, j4x - 12.70, j4y + 1.27))
    parts.append(sch_label("GND", j4x - 12.70, j4y + 1.27, 180))

    # R1, R2: Battery Voltage Divider (220k / 220k) at (198.12, 111.76) & (198.12, 127.00)
    parts.append(sch_symbol_inst("Charm:R_0805", "R1", "220k", "Resistor_SMD:R_0805_2012Metric", 198.12, 111.76, ["1", "2"]))
    parts.append(sch_symbol_inst("Charm:R_0805", "R2", "220k", "Resistor_SMD:R_0805_2012Metric", 198.12, 127.00, ["1", "2"]))
    parts.append(sch_label("BAT+", 198.12, 106.68, 90))
    parts.append(sch_wire(198.12, 116.84, 198.12, 121.92))
    parts.append(sch_wire(198.12, 119.38, 205.74, 119.38))
    parts.append(sch_label("BAT_ADC", 205.74, 119.38, 0))
    parts.append(sch_label("GND", 198.12, 132.08, 270))

    parts.append("  (text \"Note: D9 (GPIO9) left NC (BOOT strapping).\\nIf using BAT_ADC on D2/A2, move DISP_RST to D0 and leave BZ1 unpopulated.\" (at 63.50 154.94 0) (effects (font (size 1.5 1.5)) (justify left)))")
    parts.append(")")
    return "\n".join(parts) + "\n"


# ==============================================================================
# 2. KiCad PCB Layout (.kicad_pcb)
# ==============================================================================
def build_pcb() -> str:
    # Center of 38.0 mm circular board at (100.0, 100.0)
    CX, CY = 100.0, 100.0
    R = 19.0  # 38.0 mm diameter

    nets = [
        "", "3V3", "GND", "DISP_SCL", "DISP_SDA", "DISP_DC", "DISP_CS", "DISP_RST",
        "IMU_SDA", "IMU_SCL", "GPS_RX", "GPS_TX", "BUZZER_P", "BAT+", "BAT_ADC",
    ]
    nid = {name: i for i, name in enumerate(nets)}

    lines = [
        '(kicad_pcb (version 20221018) (generator "starboy_pcb_gen")',
        '  (general (thickness 1.6))',
        '  (paper "A4")',
        '  (layers',
        '    (0 "F.Cu" signal)',
        '    (31 "B.Cu" signal)',
        '    (36 "B.SilkS" user "B.Silkscreen")',
        '    (37 "F.SilkS" user "F.Silkscreen")',
        '    (38 "B.Mask" user)',
        '    (39 "F.Mask" user)',
        '    (44 "Edge.Cuts" user)',
        '    (48 "B.Courtyard" user)',
        '    (49 "F.Courtyard" user)',
        '  )',
        '  (setup',
        '    (pad_to_mask_clearance 0.05)',
        '  )',
    ]
    for i, name in enumerate(nets):
        lines.append(f'  (net {i} "{name}")')

    # Circular board outline (38 mm diameter) with flat top chord at y = 81.2 mm for flush USB-C
    y_top = CY - 18.7  # 81.3 mm (flat USB-C edge)
    dx_top = math.sqrt(R * R - (y_top - CY) ** 2)
    lines.append(f'  (gr_line (start {CX - dx_top:.3f} {y_top:.3f}) (end {CX + dx_top:.3f} {y_top:.3f}) (layer "Edge.Cuts") (width 0.12))')
    lines.append(f'  (gr_arc (start {CX + dx_top:.3f} {y_top:.3f}) (mid {CX:.3f} {CY + R:.3f}) (end {CX - dx_top:.3f} {y_top:.3f}) (layer "Edge.Cuts") (width 0.12))')

    # Underside BAT+/BAT- access window / slot silkscreen note (keepout clear of copper under U.FL & BAT pads)
    lines.append(f'  (gr_text "STARBOY CHARM v4" (at {CX:.2f} {CY + 16.5:.2f}) (layer "F.SilkS") (effects (font (size 1.0 1.0) (thickness 0.15))))')
    lines.append(f'  (gr_text "USB-C FLUSH" (at {CX:.2f} {y_top + 1.3:.2f}) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')

    # ---- Footprint: U1 XIAO ESP32-C3 (top-center, USB-C flush at y_top = 81.3) ----
    # XIAO body: 21.0 mm tall (81.3..102.3), 17.5 mm wide; pin rows at x = CX +/- 7.62, y0 = 84.5
    ux, uy0 = CX, 84.50
    xiao_left = ["BUZZER_P", "DISP_CS", "DISP_RST", "DISP_DC", "IMU_SDA", "IMU_SCL", "GPS_RX"]
    xiao_right = ["", "GND", "3V3", "DISP_SDA", "", "DISP_SCL", "GPS_TX"]
    lines.append(f'  (footprint "Charm:Seeed_XIAO_ESP32C3" (layer "F.Cu") (at {ux:.2f} {uy0:.2f})')
    lines.append(f'    (fp_text reference "U1" (at 0 -2.0) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.14))))')
    lines.append(f'    (fp_text value "XIAO_ESP32-C3" (at 0 18.2) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    lines.append('    (fp_rect (start -8.75 -3.2) (end 8.75 17.8) (layer "F.SilkS") (width 0.12))')
    lines.append('    (fp_text "U.FL CLEAR" (at 0 14.5) (layer "B.SilkS") (effects (font (size 0.7 0.7) (thickness 0.12) mirror)))')
    for i, net in enumerate(xiao_left):
        py = i * 2.54
        lines.append(f'    (pad "{i + 1}" thru_hole circle (at -7.62 {py:.2f}) (size 1.7 1.7) (drill 1.0) (layers *.Cu *.Mask) (net {nid[net]} "{net}"))')
    for i, net in enumerate(xiao_right):
        py = i * 2.54
        lines.append(f'    (pad "{14 - i}" thru_hole circle (at 7.62 {py:.2f}) (size 1.7 1.7) (drill 1.0) (layers *.Cu *.Mask) (net {nid[net]} "{net}"))')
    lines.append('  )')

    # ---- Footprint: J1 7-pin GC9A01 Display Header (bottom horizontal row at y = 113.0) ----
    j1x0, j1y = CX - 3 * 2.54, 113.00
    j1_nets = ["3V3", "GND", "DISP_SCL", "DISP_SDA", "DISP_DC", "DISP_CS", "DISP_RST"]
    lines.append(f'  (footprint "Charm:PinHeader_1x07_P2.54mm" (layer "F.Cu") (at {j1x0:.2f} {j1y:.2f})')
    lines.append('    (fp_text reference "J1" (at 7.62 -2.0) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.14))))')
    lines.append('    (fp_text value "GC9A01_7P" (at 7.62 2.2) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    for i, net in enumerate(j1_nets):
        lines.append(f'    (pad "{i + 1}" thru_hole circle (at {i * 2.54:.2f} 0) (size 1.7 1.7) (drill 1.0) (layers *.Cu *.Mask) (net {nid[net]} "{net}"))')
    lines.append('  )')

    # ---- Footprint: J2 4-pin IMU Breakout (left vertical row at x = 85.0, y = 96.0) ----
    j2x, j2y = 85.00, 96.00
    j2_nets = ["3V3", "GND", "IMU_SDA", "IMU_SCL"]
    lines.append(f'  (footprint "Charm:PinHeader_1x04_P2.54mm" (layer "F.Cu") (at {j2x:.2f} {j2y:.2f})')
    lines.append('    (fp_text reference "J2" (at 0 -1.8) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.14))))')
    lines.append('    (fp_text value "IMU" (at -2.2 3.81 90) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    for i, net in enumerate(j2_nets):
        lines.append(f'    (pad "{i + 1}" thru_hole circle (at 0 {i * 2.54:.2f}) (size 1.7 1.7) (drill 1.0) (layers *.Cu *.Mask) (net {nid[net]} "{net}"))')
    lines.append('  )')

    # ---- Footprint: J3 4-pin Optional GPS Module (right vertical row at x = 115.0, y = 96.0) ----
    j3x, j3y = 115.00, 96.00
    j3_nets = ["3V3", "GND", "GPS_TX", "GPS_RX"]
    lines.append(f'  (footprint "Charm:PinHeader_1x04_P2.54mm" (layer "F.Cu") (at {j3x:.2f} {j3y:.2f})')
    lines.append('    (fp_text reference "J3" (at 0 -1.8) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.14))))')
    lines.append('    (fp_text value "GPS" (at 2.2 3.81 90) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    for i, net in enumerate(j3_nets):
        lines.append(f'    (pad "{i + 1}" thru_hole circle (at 0 {i * 2.54:.2f}) (size 1.7 1.7) (drill 1.0) (layers *.Cu *.Mask) (net {nid[net]} "{net}"))')
    lines.append('  )')

    # ---- Footprint: BZ1 Optional 5mm Passive Piezo Buzzer (x = 85.5, y = 87.5) ----
    lines.append('  (footprint "Charm:Buzzer_5mm" (layer "F.Cu") (at 85.50 87.50)')
    lines.append('    (fp_text reference "BZ1" (at 0 -2.0) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    lines.append(f'    (pad "1" thru_hole circle (at 0 0) (size 1.7 1.7) (drill 0.9) (layers *.Cu *.Mask) (net {nid["BUZZER_P"]} "BUZZER_P"))')
    lines.append(f'    (pad "2" thru_hole circle (at 0 5.0) (size 1.7 1.7) (drill 0.9) (layers *.Cu *.Mask) (net {nid["GND"]} "GND"))')
    lines.append('  )')

    # ---- Footprint: J4 LiPo Battery Solder Pads (x = 113.5, y = 87.5) ----
    lines.append('  (footprint "Charm:LiPo_Pads_2P" (layer "F.Cu") (at 113.50 87.50)')
    lines.append('    (fp_text reference "J4" (at 0 -1.8) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    lines.append(f'    (pad "1" thru_hole circle (at 0 0) (size 1.8 1.8) (drill 1.0) (layers *.Cu *.Mask) (net {nid["BAT+"]} "BAT+"))')
    lines.append(f'    (pad "2" thru_hole circle (at 0 2.54) (size 1.8 1.8) (drill 1.0) (layers *.Cu *.Mask) (net {nid["GND"]} "GND"))')
    lines.append('  )')

    # ---- Footprints: R1, R2 0805 SMD Voltage Divider (near battery pads, x = 111.5, y = 107.0 / 109.5) ----
    lines.append('  (footprint "Charm:R_0805" (layer "F.Cu") (at 111.50 107.00)')
    lines.append('    (fp_text reference "R1" (at 0 -1.4) (layer "F.SilkS") (effects (font (size 0.7 0.7) (thickness 0.12))))')
    lines.append(f'    (pad "1" smd rect (at -0.95 0) (size 1.0 1.3) (layers F.Cu F.Paste F.Mask) (net {nid["BAT+"]} "BAT+"))')
    lines.append(f'    (pad "2" smd rect (at 0.95 0) (size 1.0 1.3) (layers F.Cu F.Paste F.Mask) (net {nid["BAT_ADC"]} "BAT_ADC"))')
    lines.append('  )')
    lines.append('  (footprint "Charm:R_0805" (layer "F.Cu") (at 111.50 109.50)')
    lines.append('    (fp_text reference "R2" (at 0 1.4) (layer "F.SilkS") (effects (font (size 0.7 0.7) (thickness 0.12))))')
    lines.append(f'    (pad "1" smd rect (at 0.95 0) (size 1.0 1.3) (layers F.Cu F.Paste F.Mask) (net {nid["BAT_ADC"]} "BAT_ADC"))')
    lines.append(f'    (pad "2" smd rect (at -0.95 0) (size 1.0 1.3) (layers F.Cu F.Paste F.Mask) (net {nid["GND"]} "GND"))')
    lines.append('  )')

    # ---- Routed Copper Traces (min 0.25 mm > 0.15 mm Robu India 6 mil rule) ----
    def seg(x1, y1, x2, y2, w, layer, net):
        lines.append(f'  (segment (start {x1:.2f} {y1:.2f}) (end {x2:.2f} {y2:.2f}) (width {w:.2f}) (layer "{layer}") (net {nid[net]}))')

    def route(pts, w, layer, net):
        for (a, b), (c, d) in zip(pts[:-1], pts[1:]):
            seg(a, b, c, d, w, layer, net)

    # Display signals (XIAO -> J1)
    route([(92.38, 87.04), (88.50, 87.04), (88.50, 108.50), (105.08, 108.50), (105.08, 113.00)], 0.25, "F.Cu", "DISP_CS")
    route([(92.38, 89.58), (89.50, 89.58), (89.50, 107.50), (107.62, 107.50), (107.62, 113.00)], 0.25, "F.Cu", "DISP_RST")
    route([(92.38, 92.12), (90.50, 92.12), (90.50, 106.50), (102.54, 106.50), (102.54, 113.00)], 0.25, "F.Cu", "DISP_DC")
    route([(107.62, 97.20), (110.50, 97.20), (110.50, 109.50), (97.46, 109.50), (97.46, 113.00)], 0.25, "F.Cu", "DISP_SCL")
    route([(107.62, 92.12), (111.50, 92.12), (111.50, 110.50), (100.00, 110.50), (100.00, 113.00)], 0.25, "F.Cu", "DISP_SDA")

    # Power 3V3 rail (0.40 mm, routed cleanly around left edge x=83.20 and right to J3.1)
    route([(107.62, 89.58), (109.50, 89.58), (109.50, 83.20), (83.20, 83.20), (83.20, 113.00), (92.38, 113.00)], 0.40, "F.Cu", "3V3")
    route([(83.20, 96.00), (85.00, 96.00)], 0.35, "F.Cu", "3V3")
    route([(109.50, 89.58), (112.00, 89.58), (112.00, 96.00), (115.00, 96.00)], 0.35, "F.Cu", "3V3")

    # IMU I2C (XIAO D4/D5 -> J2)
    route([(92.38, 94.66), (88.00, 94.66), (88.00, 101.08), (85.00, 101.08)], 0.25, "B.Cu", "IMU_SDA")
    route([(92.38, 97.20), (87.00, 97.20), (87.00, 103.62), (85.00, 103.62)], 0.25, "B.Cu", "IMU_SCL")

    # GPS UART (XIAO D6/D7 -> J3)
    route([(92.38, 99.74), (99.00, 99.74), (99.00, 103.62), (115.00, 103.62)], 0.25, "B.Cu", "GPS_RX")
    route([(107.62, 99.74), (115.00, 99.74), (115.00, 101.08)], 0.25, "B.Cu", "GPS_TX")

    # Buzzer (D0 -> BZ1.1)
    route([(92.38, 84.50), (85.50, 84.50), (85.50, 87.50)], 0.25, "F.Cu", "BUZZER_P")

    # Battery & Voltage Divider
    route([(113.50, 87.50), (112.50, 87.50), (112.50, 105.50), (110.55, 105.50), (110.55, 107.00)], 0.40, "F.Cu", "BAT+")
    route([(112.45, 107.00), (112.45, 109.50)], 0.25, "F.Cu", "BAT_ADC")

    # ---- Bottom Layer Ground Pour Zone (GND) ----
    pts_zone = []
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        px = CX + (R - 0.5) * math.cos(rad)
        raw_y = CY + (R - 0.5) * math.sin(rad)
        py = max(raw_y, y_top + 0.4)
        pts_zone.append(f"(xy {px:.2f} {py:.2f})")
    lines.append(f"""  (zone (net {nid["GND"]}) (net_name "GND") (layer "B.Cu") (uuid "{uid()}")
    (hatch edge 0.508)
    (connect_pads (clearance 0.25))
    (min_thickness 0.20)
    (fill yes (thermal_gap 0.30) (thermal_bridge_width 0.35))
    (polygon
      (pts
        {" ".join(pts_zone)}
      )
    )
  )""")

    lines.append(")")
    return "\n".join(lines) + "\n"


def main():
    sch_path = OUT_DIR / "starboy-charm.kicad_sch"
    pcb_path = OUT_DIR / "starboy-charm.kicad_pcb"
    sch_path.write_text(build_schematic(), encoding="utf-8")
    pcb_path.write_text(build_pcb(), encoding="utf-8")
    print(f"Wrote {sch_path.name} ({sch_path.stat().st_size} B) and {pcb_path.name} ({pcb_path.stat().st_size} B)")


if __name__ == "__main__":
    main()
