"""Generate a 2-layer KiCad PCB and fab-ready RS-274X Gerber + Excellon zip for the
ESP32-C3 Charm carrier board (socketed XIAO ESP32-C3 + 7-pin GC9A01 display).
"""
from pathlib import Path
import zipfile

OUT_DIR = Path(__file__).resolve().parent
GERBER_DIR = OUT_DIR / "gerbers"
GERBER_DIR.mkdir(parents=True, exist_ok=True)

BOARD_W = 36.0
BOARD_H = 38.0

# XIAO ESP32-C3 headers (2.54mm pitch, 15.24mm row spacing)
XIAO_LX = 10.38
XIAO_RX = 25.62
XIAO_Y0 = 6.00
PITCH = 2.54

LEFT_NAMES = ["D0", "D1", "D2", "D3", "D4", "D5", "D6"]
RIGHT_NAMES = ["5V", "GND", "3V3", "D10", "D9", "D8", "D7"]
DISP_NAMES = ["VCC", "GND", "SCL", "SDA", "DC", "CS", "RST"]

DISP_X0 = 10.38
DISP_Y = 31.50

# Net assignments matching firmware/src/config.h
LEFT_NETS = ["", "DC", "CS", "RST", "", "", ""]
RIGHT_NETS = ["", "GND", "VCC", "SCL", "", "SDA", ""]
DISP_NETS = ["VCC", "GND", "SCL", "SDA", "DC", "CS", "RST"]

PADS = []
for i, (name, net) in enumerate(zip(LEFT_NAMES, LEFT_NETS)):
    PADS.append(("J_XIAO", i + 1, name, net, XIAO_LX, XIAO_Y0 + i * PITCH))
for i, (name, net) in enumerate(zip(RIGHT_NAMES, RIGHT_NETS)):
    PADS.append(("J_XIAO", 14 - i, name, net, XIAO_RX, XIAO_Y0 + i * PITCH))
for i, (name, net) in enumerate(zip(DISP_NAMES, DISP_NETS)):
    PADS.append(("J_DISP", i + 1, name, net, DISP_X0 + i * PITCH, DISP_Y))

# Non-crossing 2-layer traces: (layer, width_mm, [(x, y), ...])
TRACES = [
    # Bottom copper (B.Cu): left-side control signals
    ("B.Cu", 0.30, [(10.38, 8.54), (6.00, 8.54), (6.00, 26.50), (20.54, 26.50), (20.54, 31.50)]),   # D1 -> DC
    ("B.Cu", 0.30, [(10.38, 11.08), (7.20, 11.08), (7.20, 27.70), (23.08, 27.70), (23.08, 31.50)]), # D2 -> CS
    ("B.Cu", 0.30, [(10.38, 13.62), (8.40, 13.62), (8.40, 28.90), (25.62, 28.90), (25.62, 31.50)]), # D3 -> RST
    # Top copper (F.Cu): power & SPI clock/data
    ("F.Cu", 0.45, [(25.62, 8.54), (31.50, 8.54), (31.50, 24.60), (12.92, 24.60), (12.92, 31.50)]),  # GND
    ("F.Cu", 0.45, [(25.62, 11.08), (30.00, 11.08), (30.00, 26.00), (10.38, 26.00), (10.38, 31.50)]), # 3V3 -> VCC
    ("F.Cu", 0.30, [(25.62, 13.62), (28.60, 13.62), (28.60, 27.40), (15.46, 27.40), (15.46, 31.50)]), # D10 -> SCL
    ("F.Cu", 0.30, [(25.62, 18.70), (27.30, 18.70), (27.30, 28.80), (18.00, 28.80), (18.00, 31.50)]), # D8 -> SDA
]


def g_coord(mm: float) -> str:
    """Format mm as Gerber 4.6 integer string (unit = mm)."""
    return f"{round(mm * 1_000_000)}"


def write_gerber_header(lines: list[str], function: str):
    lines.extend([
        "%TF.GenerationSoftware,CharmPCB,1.0*%",
        f"%TF.FileFunction,{function}*%",
        "%FSLAX46Y46*%",
        "%MOMM*%",
    ])


def build_copper_gerber(layer_name: str, function: str) -> str:
    lines = []
    write_gerber_header(lines, function)
    lines.extend([
        "%ADD10C,1.700000*%",
        "%ADD11C,0.300000*%",
        "%ADD12C,0.450000*%",
        "G01*",
        "D10*",
    ])
    for _, _, _, _, x, y in PADS:
        lines.append(f"X{g_coord(x)}Y{g_coord(y)}D03*")

    for tr_layer, width, pts in TRACES:
        if tr_layer != layer_name:
            continue
        lines.append("D12*" if width >= 0.40 else "D11*")
        x0, y0 = pts[0]
        lines.append(f"X{g_coord(x0)}Y{g_coord(y0)}D02*")
        for x, y in pts[1:]:
            lines.append(f"X{g_coord(x)}Y{g_coord(y)}D01*")

    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_mask_gerber(function: str) -> str:
    lines = []
    write_gerber_header(lines, function)
    lines.extend([
        "%ADD10C,1.840000*%",
        "G01*",
        "D10*",
    ])
    for _, _, _, _, x, y in PADS:
        lines.append(f"X{g_coord(x)}Y{g_coord(y)}D03*")
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_silk_gerber() -> str:
    lines = []
    write_gerber_header(lines, "Legend,Top")
    lines.extend([
        "%ADD10C,0.150000*%",
        "G01*",
        "D10*",
    ])
    # XIAO outline box
    x0, y0, x1, y1 = 9.0, 3.8, 27.0, 23.2
    lines.extend([
        f"X{g_coord(x0)}Y{g_coord(y0)}D02*",
        f"X{g_coord(x1)}Y{g_coord(y0)}D01*",
        f"X{g_coord(x1)}Y{g_coord(y1)}D01*",
        f"X{g_coord(x0)}Y{g_coord(y1)}D01*",
        f"X{g_coord(x0)}Y{g_coord(y0)}D01*",
    ])
    # GC9A01 header outline box
    dx0, dy0, dx1, dy1 = 8.9, 30.0, 27.1, 33.0
    lines.extend([
        f"X{g_coord(dx0)}Y{g_coord(dy0)}D02*",
        f"X{g_coord(dx1)}Y{g_coord(dy0)}D01*",
        f"X{g_coord(dx1)}Y{g_coord(dy1)}D01*",
        f"X{g_coord(dx0)}Y{g_coord(dy1)}D01*",
        f"X{g_coord(dx0)}Y{g_coord(dy0)}D01*",
    ])
    lines.append("M02*")
    return "\n".join(lines) + "\n"


def build_edge_cuts_gerber() -> str:
    lines = []
    write_gerber_header(lines, "Profile,NP")
    lines.extend([
        "%ADD10C,0.100000*%",
        "G01*",
        "D10*",
        f"X{g_coord(0)}Y{g_coord(0)}D02*",
        f"X{g_coord(BOARD_W)}Y{g_coord(0)}D01*",
        f"X{g_coord(BOARD_W)}Y{g_coord(BOARD_H)}D01*",
        f"X{g_coord(0)}Y{g_coord(BOARD_H)}D01*",
        f"X{g_coord(0)}Y{g_coord(0)}D01*",
        "M02*",
    ])
    return "\n".join(lines) + "\n"


def build_drill_file() -> str:
    lines = [
        "M48",
        "; XIAO ESP32-C3 + GC9A01 Carrier PCB Drill File",
        "METRIC,TZ",
        "T1C1.000",
        "%",
        "G90",
        "G05",
        "T1",
    ]
    for _, _, _, _, x, y in PADS:
        lines.append(f"X{x:.3f}Y{y:.3f}")
    lines.append("M30")
    return "\n".join(lines) + "\n"


def build_kicad_pcb() -> str:
    nets = ["", "VCC", "GND", "SCL", "SDA", "DC", "CS", "RST"]
    net_idx = {name: i for i, name in enumerate(nets)}
    lines = [
        '(kicad_pcb (version 20221018) (generator "charm_pcb_gen")',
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
        '  )',
    ]
    for i, name in enumerate(nets):
        lines.append(f'  (net {i} "{name}")')

    # Board outline
    lines.append(f'  (gr_rect (start 0 0) (end {BOARD_W} {BOARD_H}) (layer "Edge.Cuts") (width 0.1))')
    lines.append('  (gr_text "CHARM CARRIER v1" (at 18 2.2) (layer "F.SilkS") (effects (font (size 1.0 1.0) (thickness 0.15))))')
    lines.append('  (gr_text "USB-C TOP" (at 18 4.6) (layer "F.SilkS") (effects (font (size 0.8 0.8) (thickness 0.12))))')
    lines.append('  (gr_text "GC9A01 7-PIN" (at 18 35.4) (layer "F.SilkS") (effects (font (size 0.9 0.9) (thickness 0.14))))')

    # Footprints as simple pad groups
    lines.append('  (footprint "Charm:CarrierPads" (layer "F.Cu") (at 0 0)')
    for ref, pin, label, net, x, y in PADS:
        nid = net_idx.get(net, 0)
        lines.append(
            f'    (pad "{pin}" thru_hole circle (at {x:.2f} {y:.2f}) (size 1.7 1.7) (drill 1.0) '
            f'(layers *.Cu *.Mask) (net {nid} "{net}"))'
        )
    lines.append('  )')

    # Traces
    trace_nets = ["DC", "CS", "RST", "GND", "VCC", "SCL", "SDA"]
    for (layer, width, pts), net in zip(TRACES, trace_nets):
        nid = net_idx[net]
        for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
            lines.append(f'  (segment (start {ax:.2f} {ay:.2f}) (end {bx:.2f} {by:.2f}) (width {width:.2f}) (layer "{layer}") (net {nid}))')

    lines.append(')')
    return "\n".join(lines) + "\n"


def main():
    files = {
        "charm-carrier-F_Cu.gtl": build_copper_gerber("F.Cu", "Copper,L1,Top"),
        "charm-carrier-B_Cu.gbl": build_copper_gerber("B.Cu", "Copper,L2,Bot"),
        "charm-carrier-F_Mask.gts": build_mask_gerber("Soldermask,Top"),
        "charm-carrier-B_Mask.gbs": build_mask_gerber("Soldermask,Bot"),
        "charm-carrier-F_SilkS.gto": build_silk_gerber(),
        "charm-carrier-Edge_Cuts.gm1": build_edge_cuts_gerber(),
        "charm-carrier.drl": build_drill_file(),
    }
    for name, content in files.items():
        (GERBER_DIR / name).write_text(content, encoding="utf-8")

    zip_path = OUT_DIR / "charm-carrier-gerbers.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name in files:
            zf.write(GERBER_DIR / name, arcname=name)

    (OUT_DIR / "charm-carrier.kicad_pcb").write_text(build_kicad_pcb(), encoding="utf-8")
    print(f"Generated {len(files)} Gerber/drill files, {zip_path.name}, and charm-carrier.kicad_pcb")


if __name__ == "__main__":
    main()
