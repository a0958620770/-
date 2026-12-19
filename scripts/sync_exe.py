#!/usr/bin/env python3
"""
Build standalone Windows PE32 GUI executable public/Siheyuan3D.exe
embedding dist/index.html cleanly inside standard .rsrc RT_RCDATA.

Features:
- Kuomintang Blue Sky with a White Sun (青天白日徽) multi-size .rsrc icon
  (256px PNG + 48/32/16px 32bpp RGBA BMP) for Windows Explorer & taskbar.
- Embeds the offline single-file HTML bundle inside .rsrc (RT_RCDATA ID=1)
  and loads it via standard FindResourceW / SizeofResource / LoadResource /
  LockResource APIs (no EOF overlay, no VirtualAlloc, no self-CreateFileW).
- MSVC-standard read-only .rdata IAT, minimal asInvoker RT_MANIFEST,
  VS_VERSION_INFO, full .reloc HIGHLOW table, and PE checksum.
"""

from __future__ import annotations

import math
import re
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist" / "index.html"
EXE_PATH = ROOT / "public" / "Siheyuan3D.exe"

IMAGE_BASE = 0x00400000
FILE_ALIGN = 0x200
SECT_ALIGN = 0x1000


def align_up(val: int, align: int) -> int:
    return (val + align - 1) & ~(align - 1)


def pad_to(data: bytes, align: int) -> bytes:
    rem = len(data) % align
    return data if rem == 0 else data + b"\x00" * (align - rem)


def pe_checksum(data: bytes, checksum_offset: int) -> int:
    buf = bytearray(data)
    struct.pack_into("<I", buf, checksum_offset, 0)
    total = 0
    length = len(buf)
    limit = length & ~1
    for i in range(0, limit, 2):
        word = buf[i] | (buf[i + 1] << 8)
        total += word
        total = (total & 0xFFFF) + (total >> 16)
    if length & 1:
        total += buf[-1]
        total = (total & 0xFFFF) + (total >> 16)
    total = (total & 0xFFFF) + (total >> 16)
    return (total + length) & 0xFFFFFFFF


# ---------------------------------------------------------------------------
# Pure-Python Kuomintang Blue Sky with a White Sun Icon Renderer
# ---------------------------------------------------------------------------
def render_kmt_rgba(size: int) -> bytearray:
    """Render an anti-aliased size x size RGBA image of the Kuomintang emblem."""
    rgba = bytearray(size * size * 4)
    cx = size * 0.5
    cy = size * 0.5
    half = size * 0.5 - 0.5
    corner_r = size * 0.21
    inner_half = half - corner_r

    r_sun = size * 0.145
    r_gap = size * 0.182
    r_outer = size * 0.405
    cos15 = math.cos(math.pi / 12.0)
    sin15 = math.sin(math.pi / 12.0)
    x0 = r_gap * cos15
    y0 = r_gap * sin15
    x1 = r_outer

    sub = 4
    inv_sub = 1.0 / sub
    inv_samples = 1.0 / (sub * sub)

    for py in range(size):
        for px in range(size):
            r_sum = 0.0
            g_sum = 0.0
            b_sum = 0.0
            a_sum = 0.0
            for sy in range(sub):
                y = py + (sy + 0.5) * inv_sub - cy
                for sx in range(sub):
                    x = px + (sx + 0.5) * inv_sub - cx
                    ax = abs(x) - inner_half
                    ay = abs(y) - inner_half
                    ox = max(ax, 0.0)
                    oy = max(ay, 0.0)
                    sd_box = math.hypot(ox, oy) + min(max(ax, ay), 0.0) - corner_r
                    if sd_box > 0.0:
                        continue

                    dist = math.hypot(x, y)
                    is_white = False
                    if dist <= r_sun:
                        is_white = True
                    elif r_gap <= dist <= r_outer:
                        ang = math.atan2(y, x)
                        sec = abs((ang % (math.pi / 6.0)) - (math.pi / 12.0))
                        u = dist * math.cos(sec)
                        v = dist * math.sin(sec)
                        if x0 * 0.98 <= u <= x1:
                            t = (u - x0) / (x1 - x0)
                            if v <= y0 * (1.0 - t):
                                is_white = True

                    a_sum += 255.0
                    if is_white:
                        r_sum += 255.0
                        g_sum += 255.0
                        b_sum += 255.0
                    else:
                        # Kuomintang Blue (#000095)
                        b_sum += 149.0

            idx = (py * size + px) * 4
            if a_sum > 0.0:
                rgba[idx] = min(255, int(r_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 1] = min(255, int(g_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 2] = min(255, int(b_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 3] = min(255, int(a_sum * inv_samples + 0.5))
    return rgba


def encode_png_rgba(size: int, rgba: bytes) -> bytes:
    def png_chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    stride = size * 4
    for y in range(size):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", idat)
        + png_chunk(b"IEND", b"")
    )


def encode_ico_dib(size: int, rgba: bytes) -> bytes:
    """Encode 32bpp RGBA top-down -> bottom-up BGRA DIB + 1bpp AND mask for RT_ICON."""
    xor_buf = bytearray(size * size * 4)
    for y in range(size):
        src_y = size - 1 - y
        for x in range(size):
            si = (src_y * size + x) * 4
            di = (y * size + x) * 4
            xor_buf[di] = rgba[si + 2]      # B
            xor_buf[di + 1] = rgba[si + 1]  # G
            xor_buf[di + 2] = rgba[si]      # R
            xor_buf[di + 3] = rgba[si + 3]  # A

    and_stride = ((size + 31) // 32) * 4
    and_buf = bytes(and_stride * size)
    bih = struct.pack(
        "<IIIHHIIIIII",
        40,            # biSize
        size,          # biWidth
        size * 2,      # biHeight (XOR + AND)
        1,             # biPlanes
        32,            # biBitCount
        0,             # biCompression (BI_RGB)
        len(xor_buf) + len(and_buf),
        0, 0, 0, 0,
    )
    return bih + bytes(xor_buf) + and_buf


# ---------------------------------------------------------------------------
# Minimal Deterministic x86-32 Assembler (Tracks all VA fixups for .reloc)
# ---------------------------------------------------------------------------
class X86Asm:
    def __init__(self, code_rva: int, image_base: int) -> None:
        self.code_rva = code_rva
        self.image_base = image_base
        self.buf = bytearray()
        self.labels: dict[str, int] = {}
        self.rel_fixups: list[tuple[int, str]] = []
        self.abs_fixup_rvas: list[int] = []

    def label(self, name: str) -> None:
        self.labels[name] = len(self.buf)

    def push_imm(self, val: int) -> None:
        val &= 0xFFFFFFFF
        if val <= 0x7F or val >= 0xFFFFFF80:
            self.buf.extend(b"\x6a" + struct.pack("<B", val & 0xFF))
        else:
            self.buf.extend(b"\x68" + struct.pack("<I", val))

    def push_va(self, va: int) -> None:
        self.buf.append(0x68)
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<I", va & 0xFFFFFFFF))

    def push_eax(self) -> None:
        self.buf.append(0x50)

    def push_ebx(self) -> None:
        self.buf.append(0x53)

    def push_esi(self) -> None:
        self.buf.append(0x56)

    def push_edi(self) -> None:
        self.buf.append(0x57)

    def mov_ebx_eax(self) -> None:
        self.buf.extend(b"\x89\xc3")

    def mov_esi_eax(self) -> None:
        self.buf.extend(b"\x89\xc6")

    def mov_edi_eax(self) -> None:
        self.buf.extend(b"\x89\xc7")

    def mov_edi_va(self, va: int) -> None:
        self.buf.append(0xBF)
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<I", va & 0xFFFFFFFF))

    def test_eax_eax(self) -> None:
        self.buf.extend(b"\x85\xc0")

    def cmp_eax_imm(self, val: int) -> None:
        if -128 <= val <= 127:
            self.buf.extend(b"\x83\xf8" + struct.pack("<b", val))
        else:
            self.buf.extend(b"\x3d" + struct.pack("<i", val))

    def call_iat(self, iat_va: int) -> None:
        self.buf.extend(b"\xff\x15")
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<I", iat_va & 0xFFFFFFFF))

    def align_stack16(self) -> None:
        self.buf.extend(b"\x83\xe4\xf0")  # and esp, -16

    def mov_mem32_imm(self, dst_va: int, val: int) -> None:
        self.buf.extend(b"\xc7\x05")
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<II", dst_va & 0xFFFFFFFF, val & 0xFFFFFFFF))

    def mov_mem32_va(self, dst_va: int, ptr_va: int) -> None:
        self.buf.extend(b"\xc7\x05")
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<I", dst_va & 0xFFFFFFFF))
        self.abs_fixup_rvas.append(self.code_rva + len(self.buf))
        self.buf.extend(struct.pack("<I", ptr_va & 0xFFFFFFFF))

    def jmp(self, label: str) -> None:
        self.buf.extend(b"\xe9\x00\x00\x00\x00")
        self.rel_fixups.append((len(self.buf) - 4, label))

    def jcc(self, opcode_short: int, label: str) -> None:
        opcode_near = 0x80 | (opcode_short & 0x0F)
        self.buf.extend(bytes([0x0F, opcode_near]) + b"\x00\x00\x00\x00")
        self.rel_fixups.append((len(self.buf) - 4, label))

    def jz(self, label: str) -> None:
        self.jcc(0x74, label)

    def jnz(self, label: str) -> None:
        self.jcc(0x75, label)

    def ja(self, label: str) -> None:
        self.jcc(0x77, label)

    def slash_to_fwd_loop(self, uri_va: int) -> None:
        """Convert all Windows L'\\\\' characters to L'/' inside UTF-16LE NUL-terminated buffer."""
        self.mov_edi_va(uri_va)
        self.label("slash_loop")
        self.buf.extend(b"\x66\x8b\x07")          # mov ax, [edi]
        self.buf.extend(b"\x66\x85\xc0")          # test ax, ax
        self.jz("slash_done")
        self.buf.extend(b"\x66\x3d\x5c\x00")      # cmp ax, 0x005C ('\\')
        self.jnz("slash_next")
        self.buf.extend(b"\x66\xc7\x07\x2f\x00")  # mov word ptr [edi], 0x002F ('/')
        self.label("slash_next")
        self.buf.extend(b"\x83\xc7\x02")          # add edi, 2
        self.jmp("slash_loop")
        self.label("slash_done")

    def finalize(self) -> bytes:
        for pos, name in self.rel_fixups:
            target = self.labels[name]
            disp = target - (pos + 4)
            struct.pack_into("<i", self.buf, pos, disp)
        return bytes(self.buf)


# ---------------------------------------------------------------------------
# .rdata (Strings + Import Directory + Read-Only IAT) Builder
# ---------------------------------------------------------------------------
def build_rdata_with_iat(
    dll_imports: list[tuple[str, list[str]]],
    rdata_rva: int,
) -> tuple[bytes, dict[str, int], dict[str, int], int, int, int, int]:
    """
    Place strings, ILTs, Hint/Names, Import Directory, AND IAT inside read-only
    .rdata (0x40000040) matching standard MSVC PE layout.
    """
    rdata = bytearray()
    str_vas: dict[str, int] = {}

    def add_wstr(key: str, text: str) -> int:
        if len(rdata) & 1:
            rdata.append(0)
        va = IMAGE_BASE + rdata_rva + len(rdata)
        rdata.extend((text + "\0").encode("utf-16-le"))
        str_vas[key] = va
        return va

    add_wstr("filename", "Siheyuan3D.html")
    add_wstr("filename_fallback", "Siheyuan3D_run.html")
    add_wstr("open", "open")
    add_wstr("msedge", "msedge.exe")
    add_wstr("msedge_x86", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    add_wstr("msedge_x64", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")
    add_wstr("chrome", "chrome.exe")
    add_wstr("chrome_x64", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    add_wstr("chrome_x86", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe")
    add_wstr("app_file_prefix", '--new-window --app="file:///')
    add_wstr("quote", '"')
    add_wstr("err_title", "京華四合院 3D - 啟動失敗")
    add_wstr("err_msg", "無法解壓或啟動瀏覽器，請檢查系統權限或確認 Microsoft Edge 已安裝。")

    while len(rdata) % 4 != 0:
        rdata.append(0)

    # IAT placed cleanly at the front of import tables inside read-only .rdata
    iat_start_rva = rdata_rva + len(rdata)
    iat_vas: dict[str, int] = {}
    iat_rvas: dict[str, int] = {}
    iat_offsets: dict[str, int] = {}
    for dll_name, funcs in dll_imports:
        iat_rvas[dll_name] = rdata_rva + len(rdata)
        iat_offsets[dll_name] = len(rdata)
        for fn in funcs:
            iat_vas[fn] = IMAGE_BASE + rdata_rva + len(rdata)
            rdata.extend(b"\x00\x00\x00\x00")
        rdata.extend(b"\x00\x00\x00\x00")
    iat_total_size = (rdata_rva + len(rdata)) - iat_start_rva

    # ILTs
    ilt_offsets: dict[str, int] = {}
    for dll_name, funcs in dll_imports:
        ilt_offsets[dll_name] = len(rdata)
        rdata.extend(b"\x00" * ((len(funcs) + 1) * 4))

    # DLL ASCII names
    dll_name_rvas: dict[str, int] = {}
    for dll_name, _ in dll_imports:
        dll_name_rvas[dll_name] = rdata_rva + len(rdata)
        rdata.extend(dll_name.encode("ascii") + b"\x00")
    if len(rdata) & 1:
        rdata.append(0)

    # Hint/Name entries -> populate both ILT and IAT
    for dll_name, funcs in dll_imports:
        for idx, fn in enumerate(funcs):
            if len(rdata) & 1:
                rdata.append(0)
            hrva = rdata_rva + len(rdata)
            rdata.extend(struct.pack("<H", 0) + fn.encode("ascii") + b"\x00")
            struct.pack_into("<I", rdata, ilt_offsets[dll_name] + idx * 4, hrva)
            struct.pack_into("<I", rdata, iat_offsets[dll_name] + idx * 4, hrva)

    while len(rdata) % 4 != 0:
        rdata.append(0)

    # Import Directory Table
    import_dir_offset = len(rdata)
    import_dir_rva = rdata_rva + import_dir_offset
    import_dir_size = (len(dll_imports) + 1) * 20
    rdata.extend(b"\x00" * import_dir_size)
    for idx, (dll_name, _) in enumerate(dll_imports):
        struct.pack_into(
            "<IIIII",
            rdata,
            import_dir_offset + idx * 20,
            rdata_rva + ilt_offsets[dll_name],
            0,
            0,
            dll_name_rvas[dll_name],
            iat_rvas[dll_name],
        )

    return (
        bytes(rdata),
        str_vas,
        iat_vas,
        import_dir_rva,
        import_dir_size,
        iat_start_rva,
        iat_total_size,
    )


def build_vs_version_info() -> bytes:
    """Build minimal valid VS_VERSION_INFO resource block (UTF-16LE, 32-bit aligned)."""
    def pad4(b: bytearray) -> None:
        while len(b) % 4 != 0:
            b.append(0)

    def make_str(key: str, val: str) -> bytes:
        buf = bytearray(6)
        buf.extend((key + "\0").encode("utf-16-le"))
        pad4(buf)
        val_bytes = (val + "\0").encode("utf-16-le")
        val_len_wchars = len(val_bytes) // 2
        buf.extend(val_bytes)
        pad4(buf)
        struct.pack_into("<HHH", buf, 0, len(buf), val_len_wchars, 1)
        return bytes(buf)

    str_table_children = b"".join(
        [
            make_str("CompanyName", "Siheyuan 3D Studio"),
            make_str("FileDescription", "京華四合院 · 3D 建築景觀模型"),
            make_str("FileVersion", "6.3.0.0"),
            make_str("InternalName", "Siheyuan3D"),
            make_str("OriginalFilename", "Siheyuan3D.exe"),
            make_str("ProductName", "京華四合院 3D"),
            make_str("ProductVersion", "6.3.0.0"),
        ]
    )
    st_hdr = bytearray(6)
    st_hdr.extend("040904B0\0".encode("utf-16-le"))
    pad4(st_hdr)
    st_hdr.extend(str_table_children)
    struct.pack_into("<HHH", st_hdr, 0, len(st_hdr), 0, 1)

    sfi_hdr = bytearray(6)
    sfi_hdr.extend("StringFileInfo\0".encode("utf-16-le"))
    pad4(sfi_hdr)
    sfi_hdr.extend(st_hdr)
    struct.pack_into("<HHH", sfi_hdr, 0, len(sfi_hdr), 0, 1)

    var_hdr = bytearray(6)
    var_hdr.extend("Translation\0".encode("utf-16-le"))
    pad4(var_hdr)
    var_hdr.extend(struct.pack("<HH", 0x0409, 0x04B0))
    struct.pack_into("<HHH", var_hdr, 0, len(var_hdr), 4, 0)

    vfi_hdr = bytearray(6)
    vfi_hdr.extend("VarFileInfo\0".encode("utf-16-le"))
    pad4(vfi_hdr)
    vfi_hdr.extend(var_hdr)
    struct.pack_into("<HHH", vfi_hdr, 0, len(vfi_hdr), 0, 1)

    fixed_info = struct.pack(
        "<IIIIIIIIIIIII",
        0xFEEF04BD,
        0x00010000,
        0x00060003,
        0x00000000,
        0x00060003,
        0x00000000,
        0x0000003F,
        0x00000000,
        0x00040004,
        0x00000001,
        0x00000000,
        0, 0,
    )

    root = bytearray(6)
    root.extend("VS_VERSION_INFO\0".encode("utf-16-le"))
    pad4(root)
    root.extend(fixed_info)
    pad4(root)
    root.extend(sfi_hdr)
    pad4(root)
    root.extend(vfi_hdr)
    struct.pack_into("<HHH", root, 0, len(root), len(fixed_info), 0)
    return bytes(root)


def build_rsrc_section(
    rsrc_rva: int,
    icon_entries: list[tuple[int, int, bytes]],
    html_bytes: bytes,
    manifest_xml: bytes,
    version_bytes: bytes,
) -> bytes:
    """
    Build Windows .rsrc directory tree:
      Type 3  (RT_ICON):       IDs 1..N -> Lang 0x0409
      Type 10 (RT_RCDATA):     ID 1     -> Lang 0x0409 (HTML app bundle)
      Type 14 (RT_GROUP_ICON): ID 1     -> Lang 0x0409
      Type 16 (RT_VERSION):    ID 1     -> Lang 0x0409
      Type 24 (RT_MANIFEST):   ID 1     -> Lang 0x0409
    Type IDs strictly sorted numerically ascending (3, 10, 14, 16, 24).
    """
    grp_header = struct.pack("<HHH", 0, 1, len(icon_entries))
    grp_items = []
    for idx, (sz, bitcount, blob) in enumerate(icon_entries, start=1):
        w = 0 if sz >= 256 else sz
        h = 0 if sz >= 256 else sz
        grp_items.append(
            struct.pack("<BBBBHHIH", w, h, 0, 0, 1, bitcount, len(blob), idx)
        )
    group_icon_blob = grp_header + b"".join(grp_items)

    # Strictly sorted Type IDs: 3, 10, 14, 16, 24
    types: list[tuple[int, list[tuple[int, bytes]]]] = [
        (3, [(idx, blob) for idx, (_, _, blob) in enumerate(icon_entries, start=1)]),
        (10, [(1, html_bytes)]),
        (14, [(1, group_icon_blob)]),
        (16, [(1, version_bytes)]),
        (24, [(1, manifest_xml)]),
    ]

    total_items = sum(len(items) for _, items in types)
    off = 16 + len(types) * 8
    type_dir_offs: dict[int, int] = {}
    lang_dir_offs: dict[tuple[int, int], int] = {}
    for tid, items in types:
        type_dir_offs[tid] = off
        off += 16 + len(items) * 8
    for tid, items in types:
        for iid, _ in items:
            lang_dir_offs[(tid, iid)] = off
            off += 24
    data_entries_off = off
    off += total_items * 16
    blobs_start_off = (off + 7) & ~7

    rsrc = bytearray(blobs_start_off)
    struct.pack_into("<IIHHHH", rsrc, 0, 0, 0, 0, 0, 0, len(types))
    cur_data_entry_off = data_entries_off
    cur_blob_off = blobs_start_off

    for t_idx, (tid, items) in enumerate(types):
        t_off = type_dir_offs[tid]
        struct.pack_into("<II", rsrc, 16 + t_idx * 8, tid, 0x80000000 | t_off)
        struct.pack_into("<IIHHHH", rsrc, t_off, 0, 0, 0, 0, 0, len(items))
        for i_idx, (iid, blob) in enumerate(items):
            l_off = lang_dir_offs[(tid, iid)]
            struct.pack_into("<II", rsrc, t_off + 16 + i_idx * 8, iid, 0x80000000 | l_off)
            struct.pack_into("<IIHHHH", rsrc, l_off, 0, 0, 0, 0, 0, 1)
            struct.pack_into("<II", rsrc, l_off + 16, 0x0409, cur_data_entry_off)
            while len(rsrc) < cur_blob_off:
                rsrc.append(0)
            blob_rva = rsrc_rva + len(rsrc)
            rsrc.extend(blob)
            while len(rsrc) % 4 != 0:
                rsrc.append(0)
            cur_blob_off = len(rsrc)
            struct.pack_into("<IIII", rsrc, cur_data_entry_off, blob_rva, len(blob), 0, 0)
            cur_data_entry_off += 16

    return bytes(rsrc)


def build_reloc_section(fixup_rvas: list[int]) -> bytes:
    """Build PE Base Relocation table (IMAGE_REL_BASED_HIGHLOW = 3) grouped by 4KB page."""
    pages: dict[int, list[int]] = {}
    for rva in sorted(set(fixup_rvas)):
        page = rva & ~0xFFF
        pages.setdefault(page, []).append(rva & 0xFFF)

    out = bytearray()
    for page in sorted(pages):
        offsets = pages[page]
        entries = [(3 << 12) | off for off in offsets]
        if len(entries) % 2 == 1:
            entries.append(0)
        block_size = 8 + len(entries) * 2
        out.extend(struct.pack("<II", page, block_size))
        for e in entries:
            out.extend(struct.pack("<H", e))
    return bytes(out)


def make_section_header(
    name: bytes,
    vsize: int,
    va: int,
    raw_size: int,
    raw_ptr: int,
    characteristics: int,
) -> bytes:
    return struct.pack(
        "<8sIIIIIIHHI",
        name.ljust(8, b"\x00"),
        vsize,
        va,
        raw_size,
        raw_ptr,
        0,
        0,
        0,
        0,
        characteristics,
    )


def main() -> None:
    if not DIST_HTML.exists():
        raise FileNotFoundError(f"Missing {DIST_HTML}. Run npm run build first.")

    # Prepare clean offline HTML payload (strip CORS crossorigin attributes so file:/// never blocks)
    html_text = DIST_HTML.read_text(encoding="utf-8")
    html_text = re.sub(r'\s+crossorigin(?:="[^"]*")?', "", html_text)
    html_bytes = html_text.encode("utf-8")
    payload_size = len(html_bytes)

    dll_imports = [
        (
            "KERNEL32.dll",
            [
                "FindResourceW",
                "LoadResource",
                "LockResource",
                "SizeofResource",
                "GetTempPathW",
                "lstrcpyW",
                "lstrcatW",
                "CreateFileW",
                "WriteFile",
                "CloseHandle",
                "Sleep",
                "ExitProcess",
            ],
        ),
        ("SHELL32.dll", ["ShellExecuteW", "ShellExecuteExW"]),
        ("OLE32.dll", ["CoInitializeEx"]),
        ("USER32.dll", ["MessageBoxW"]),
    ]

    TEXT_RVA = 0x1000
    RDATA_RVA = 0x2000
    (
        rdata_raw,
        str_vas,
        iat_vas,
        import_dir_rva,
        import_dir_size,
        iat_rva,
        iat_total_size,
    ) = build_rdata_with_iat(dll_imports, RDATA_RVA)

    DATA_RVA = RDATA_RVA + align_up(len(rdata_raw), SECT_ALIGN)
    data_base_va = IMAGE_BASE + DATA_RVA
    buf_temp_dir = data_base_va + 0x0000    # 520 WCHARs (1040 B)
    buf_temp_path = data_base_va + 0x0480   # 520 WCHARs (1040 B)
    buf_uri = data_base_va + 0x0900         # 520 WCHARs (1040 B)
    buf_arg = data_base_va + 0x0D80         # 600 WCHARs (1200 B)
    buf_io = data_base_va + 0x1280          # DWORD (4 B)
    buf_sei = data_base_va + 0x1300         # SHELLEXECUTEINFOW (60 B)
    data_raw = bytes(FILE_ALIGN)
    data_vsize = 0x2000

    # Assemble clean x86-32 stub using standard .rsrc RT_RCDATA resource loading
    asm = X86Asm(TEXT_RVA, IMAGE_BASE)
    asm.align_stack16()

    # 1. CoInitializeEx(NULL, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE = 6)
    asm.push_imm(6)
    asm.push_imm(0)
    asm.call_iat(iat_vas["CoInitializeEx"])

    # 2. hRes = FindResourceW(NULL, MAKEINTRESOURCEW(1), MAKEINTRESOURCEW(10 = RT_RCDATA))
    asm.push_imm(10)
    asm.push_imm(1)
    asm.push_imm(0)
    asm.call_iat(iat_vas["FindResourceW"])
    asm.test_eax_eax()
    asm.jz("show_error_exit")
    asm.mov_ebx_eax()        # ebx = hRes

    # 3. cbSize = SizeofResource(NULL, hRes) -> edi
    asm.push_ebx()
    asm.push_imm(0)
    asm.call_iat(iat_vas["SizeofResource"])
    asm.test_eax_eax()
    asm.jz("show_error_exit")
    asm.mov_edi_eax()        # edi = cbSize

    # 4. hGlb = LoadResource(NULL, hRes)
    asm.push_ebx()
    asm.push_imm(0)
    asm.call_iat(iat_vas["LoadResource"])
    asm.test_eax_eax()
    asm.jz("show_error_exit")

    # 5. pHtml = LockResource(hGlb) -> esi
    asm.push_eax()
    asm.call_iat(iat_vas["LockResource"])
    asm.test_eax_eax()
    asm.jz("show_error_exit")
    asm.mov_esi_eax()        # esi = pHtml (read-only view in .rsrc)

    # 6. GetTempPathW(500, buf_temp_dir)  -- stdcall pushes RIGHT-TO-LEFT: lpBuffer, then nBufferLength!
    asm.push_va(buf_temp_dir)
    asm.push_imm(500)
    asm.call_iat(iat_vas["GetTempPathW"])
    asm.test_eax_eax()
    asm.jz("show_error_exit")

    # 7. Create %TEMP%\Siheyuan3D.html with full share mode (FILE_SHARE_READ|WRITE|DELETE = 7)
    asm.push_va(buf_temp_dir)
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["lstrcpyW"])
    asm.push_va(str_vas["filename"])
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["lstrcatW"])

    asm.push_imm(0)
    asm.push_imm(0x80)
    asm.push_imm(2)          # CREATE_ALWAYS
    asm.push_imm(0)
    asm.push_imm(7)          # FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE
    asm.push_imm(0x40000000) # GENERIC_WRITE
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["CreateFileW"])
    asm.cmp_eax_imm(-1)
    asm.jnz("got_out_handle")

    # Fallback filename %TEMP%\Siheyuan3D_run.html if primary is held open
    asm.push_va(buf_temp_dir)
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["lstrcpyW"])
    asm.push_va(str_vas["filename_fallback"])
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["lstrcatW"])

    asm.push_imm(0)
    asm.push_imm(0x80)
    asm.push_imm(2)
    asm.push_imm(0)
    asm.push_imm(7)
    asm.push_imm(0x40000000)
    asm.push_va(buf_temp_path)
    asm.call_iat(iat_vas["CreateFileW"])
    asm.cmp_eax_imm(-1)
    asm.jz("show_error_exit")

    asm.label("got_out_handle")
    asm.mov_ebx_eax()        # ebx = hOut

    # 8. WriteFile(hOut, pHtml=esi, cbSize=edi, &buf_io, 0) & CloseHandle(hOut)
    asm.push_imm(0)
    asm.push_va(buf_io)
    asm.push_edi()
    asm.push_esi()
    asm.push_ebx()
    asm.call_iat(iat_vas["WriteFile"])
    asm.push_eax()           # preserve WriteFile BOOL across CloseHandle
    asm.push_ebx()
    asm.call_iat(iat_vas["CloseHandle"])
    asm.buf.append(0x58)     # pop eax
    asm.test_eax_eax()
    asm.jz("show_error_exit")

    # 9. Convert path to forward-slash URI & build --app="file:///C:/.../Siheyuan3D.html"
    asm.push_va(buf_temp_path)
    asm.push_va(buf_uri)
    asm.call_iat(iat_vas["lstrcpyW"])
    asm.slash_to_fwd_loop(buf_uri)

    asm.push_va(str_vas["app_file_prefix"])
    asm.push_va(buf_arg)
    asm.call_iat(iat_vas["lstrcpyW"])
    asm.push_va(buf_uri)
    asm.push_va(buf_arg)
    asm.call_iat(iat_vas["lstrcatW"])
    asm.push_va(str_vas["quote"])
    asm.push_va(buf_arg)
    asm.call_iat(iat_vas["lstrcatW"])

    # 10. Try Microsoft Edge app mode -> Google Chrome app mode -> default shell open
    #     Use ShellExecuteExW with SEE_MASK_FLAG_NO_UI (0x0400) so missing browsers never pop OS dialogs.
    asm.mov_mem32_imm(buf_sei + 0, 60)                   # cbSize = sizeof(SHELLEXECUTEINFOW)
    asm.mov_mem32_imm(buf_sei + 4, 0x00000400)           # fMask = SEE_MASK_FLAG_NO_UI
    asm.mov_mem32_va(buf_sei + 12, str_vas["open"])      # lpVerb
    asm.mov_mem32_va(buf_sei + 20, buf_arg)              # lpParameters
    asm.mov_mem32_imm(buf_sei + 28, 1)                   # nShow = SW_SHOWNORMAL

    for exe_key in ("msedge", "msedge_x86", "msedge_x64", "chrome", "chrome_x64", "chrome_x86"):
        asm.mov_mem32_va(buf_sei + 16, str_vas[exe_key])
        asm.push_va(buf_sei)
        asm.call_iat(iat_vas["ShellExecuteExW"])
        asm.test_eax_eax()
        asm.jnz("done_ok")

    asm.push_imm(1)
    asm.push_imm(0)
    asm.push_imm(0)
    asm.push_va(buf_temp_path)
    asm.push_va(str_vas["open"])
    asm.push_imm(0)
    asm.call_iat(iat_vas["ShellExecuteW"])
    asm.cmp_eax_imm(32)
    asm.ja("done_ok")
    asm.jmp("show_error_exit")

    asm.label("done_ok")
    asm.push_imm(800)
    asm.call_iat(iat_vas["Sleep"])
    asm.push_imm(0)
    asm.call_iat(iat_vas["ExitProcess"])

    asm.label("show_error_exit")
    asm.push_imm(0x10)       # MB_ICONERROR
    asm.push_va(str_vas["err_title"])
    asm.push_va(str_vas["err_msg"])
    asm.push_imm(0)
    asm.call_iat(iat_vas["MessageBoxW"])
    asm.push_imm(1)
    asm.call_iat(iat_vas["ExitProcess"])

    text_raw = asm.finalize()

    # Generate Kuomintang Blue Sky with a White Sun icons & clean minimal manifest
    rgba_256 = render_kmt_rgba(256)
    rgba_48 = render_kmt_rgba(48)
    rgba_32 = render_kmt_rgba(32)
    rgba_16 = render_kmt_rgba(16)
    icon_entries = [
        (256, 32, encode_png_rgba(256, rgba_256)),
        (48, 32, encode_ico_dib(48, rgba_48)),
        (32, 32, encode_ico_dib(32, rgba_32)),
        (16, 32, encode_ico_dib(16, rgba_16)),
    ]
    manifest_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
        '<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">\r\n'
        '  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">\r\n'
        '    <security>\r\n'
        '      <requestedPrivileges>\r\n'
        '        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>\r\n'
        '      </requestedPrivileges>\r\n'
        '    </security>\r\n'
        '  </trustInfo>\r\n'
        '</assembly>\r\n'
    ).encode("utf-8")

    RSRC_RVA = DATA_RVA + align_up(data_vsize, SECT_ALIGN)
    rsrc_raw = build_rsrc_section(
        RSRC_RVA,
        icon_entries,
        html_bytes,
        manifest_xml,
        build_vs_version_info(),
    )

    RELOC_RVA = RSRC_RVA + align_up(len(rsrc_raw), SECT_ALIGN)
    reloc_raw = build_reloc_section(asm.abs_fixup_rvas)

    # Compute exact file offsets for all 5 sections (ZERO EOF overlay!)
    headers_size = 0x400
    text_raw_padded = pad_to(text_raw, FILE_ALIGN)
    rdata_raw_padded = pad_to(rdata_raw, FILE_ALIGN)
    data_raw_padded = pad_to(data_raw, FILE_ALIGN)
    rsrc_raw_padded = pad_to(rsrc_raw, FILE_ALIGN)
    reloc_raw_padded = pad_to(reloc_raw, FILE_ALIGN)

    text_raw_ptr = headers_size
    rdata_raw_ptr = text_raw_ptr + len(text_raw_padded)
    data_raw_ptr = rdata_raw_ptr + len(rdata_raw_padded)
    rsrc_raw_ptr = data_raw_ptr + len(data_raw_padded)
    reloc_raw_ptr = rsrc_raw_ptr + len(rsrc_raw_padded)

    size_of_image = RELOC_RVA + align_up(len(reloc_raw), SECT_ALIGN)

    # DOS Header + stub
    e_lfanew = 0x80
    dos_header = bytearray(0x80)
    dos_header[0:2] = b"MZ"
    struct.pack_into("<H", dos_header, 2, 0x0090)
    struct.pack_into("<H", dos_header, 4, 0x0003)
    struct.pack_into("<H", dos_header, 8, 0x0004)
    struct.pack_into("<H", dos_header, 12, 0xFFFF)
    struct.pack_into("<H", dos_header, 16, 0x00B8)
    struct.pack_into("<H", dos_header, 24, 0x0040)
    struct.pack_into("<I", dos_header, 60, e_lfanew)
    dos_stub = (
        b"\x0e\x1f\xba\x0e\x00\xb4\x09\xcd\x21\xb8\x01\x4c\xcd\x21"
        b"This program requires Microsoft Windows.\r\n$"
    )
    dos_header[0x40 : 0x40 + len(dos_stub)] = dos_stub

    # COFF Header (5 sections, relocs present)
    coff_header = struct.pack(
        "<HHIIIHH",
        0x014C,      # IMAGE_FILE_MACHINE_I386
        5,           # NumberOfSections
        0x699B0000,
        0, 0, 224,
        0x0102,      # EXECUTABLE_IMAGE | 32BIT_MACHINE
    )

    opt_std_win = struct.pack(
        "<HBBIIIIIIIIIHHHHHHIIIIHHIIIIII",
        0x010B,             # PE32
        14, 0,
        len(text_raw_padded),
        len(rdata_raw_padded) + len(data_raw_padded) + len(rsrc_raw_padded) + len(reloc_raw_padded),
        0,
        TEXT_RVA,           # AddressOfEntryPoint
        TEXT_RVA,           # BaseOfCode
        RDATA_RVA,          # BaseOfData
        IMAGE_BASE,
        SECT_ALIGN,
        FILE_ALIGN,
        5, 1,               # Major/Minor OSVersion (5.1)
        6, 3,               # Major/Minor ImageVersion
        5, 1,               # Major/Minor SubsystemVersion (5.1)
        0,
        size_of_image,
        headers_size,
        0,
        2,                  # IMAGE_SUBSYSTEM_WINDOWS_GUI
        0x8140,             # DYNAMIC_BASE | NX_COMPAT | TERMINAL_SERVER_AWARE
        0x100000, 0x1000,
        0x100000, 0x1000,
        0,
        16,
    )

    data_dirs = bytearray(16 * 8)
    struct.pack_into("<II", data_dirs, 1 * 8, import_dir_rva, import_dir_size)        # Import
    struct.pack_into("<II", data_dirs, 2 * 8, RSRC_RVA, len(rsrc_raw))                # Resource (.rsrc)
    struct.pack_into("<II", data_dirs, 5 * 8, RELOC_RVA, len(reloc_raw))              # BaseReloc (.reloc)
    struct.pack_into("<II", data_dirs, 12 * 8, iat_rva, iat_total_size)               # IAT (inside .rdata)

    section_headers = (
        make_section_header(b".text", len(text_raw), TEXT_RVA, len(text_raw_padded), text_raw_ptr, 0x60000020)
        + make_section_header(b".rdata", len(rdata_raw), RDATA_RVA, len(rdata_raw_padded), rdata_raw_ptr, 0x40000040)
        + make_section_header(b".data", data_vsize, DATA_RVA, len(data_raw_padded), data_raw_ptr, 0xC0000040)
        + make_section_header(b".rsrc", len(rsrc_raw), RSRC_RVA, len(rsrc_raw_padded), rsrc_raw_ptr, 0x40000040)
        + make_section_header(b".reloc", len(reloc_raw), RELOC_RVA, len(reloc_raw_padded), reloc_raw_ptr, 0x42000040)
    )

    all_headers = bytes(dos_header) + b"PE\x00\x00" + coff_header + opt_std_win + bytes(data_dirs) + section_headers
    assert len(all_headers) <= headers_size, f"Headers overflowed {len(all_headers)} > {headers_size}"
    all_headers = all_headers.ljust(headers_size, b"\x00")

    full_exe = bytearray(
        all_headers
        + text_raw_padded
        + rdata_raw_padded
        + data_raw_padded
        + rsrc_raw_padded
        + reloc_raw_padded
    )
    checksum = pe_checksum(bytes(full_exe), e_lfanew + 24 + 64)
    struct.pack_into("<I", full_exe, e_lfanew + 24 + 64, checksum)

    # Self-verify PE structure and zero EOF overlay
    assert full_exe[:2] == b"MZ"
    assert full_exe[e_lfanew : e_lfanew + 4] == b"PE\x00\x00"
    assert len(full_exe) == reloc_raw_ptr + len(reloc_raw_padded)
    assert html_bytes in full_exe

    EXE_PATH.parent.mkdir(parents=True, exist_ok=True)
    EXE_PATH.write_bytes(bytes(full_exe))
    print(
        f"[EXE Sync] SUCCESS: {EXE_PATH.relative_to(ROOT)} built "
        f"({len(full_exe):,} B, 0 overlay bytes, RT_RCDATA HTML={payload_size:,} B, "
        f".rdata IAT={iat_total_size} B, KMT .rsrc={len(rsrc_raw):,} B, "
        f".reloc={len(asm.abs_fixup_rvas)} fixups, checksum=0x{checksum:08x})."
    )


if __name__ == "__main__":
    main()
