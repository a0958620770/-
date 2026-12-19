#!/usr/bin/env python3
"""
Rebuild and v1 + v2 sign public/Siheyuan3D.apk using the freshly compiled dist/index.html.
Features:
- Pure-Python Kuomintang Blue Sky with a White Sun (青天白日徽) multi-density mipmap icons
  (mdpi 48, hdpi 72, xhdpi 96, xxhdpi 144, xxxhdpi 192).
- Pure-Python Android binary resources.arsc defining @mipmap/ic_launcher (0x7f010000),
  stored uncompressed (ZIP_STORED) and 4-byte aligned for Android 11+ compatibility.
- Idempotent AXML patcher adding android:icon="@mipmap/ic_launcher" to <application>
  inside AndroidManifest.xml while preserving existing app metadata and classes.dex.
- Full JAR v1 (SHA-256 CMS) + Android APK Signature Scheme v2 (0x7109871a) verification.
"""

from __future__ import annotations

import base64
import hashlib
import math
import os
import struct
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist" / "index.html"
APK_PATH = ROOT / "public" / "Siheyuan3D.apk"
IDSIG_PATH = ROOT / "public" / "Siheyuan3D.apk.idsig"

APK_SIG_BLOCK_MAGIC = b"APK Sig Block 42"
APK_SIG_V2_BLOCK_ID = 0x7109871A
VERITY_PADDING_BLOCK_ID = 0x42726577
SIG_RSA_PKCS1_V1_5_SHA256 = 0x0103
CHUNK_SIZE = 1024 * 1024  # 1 MiB

RES_ICON_ID = 0x7F010000
ATTR_ICON_RES_ID = 0x01010002

MIPMAP_SPECS = [
    ("res/mipmap-mdpi-v4/ic_launcher.png", 48, 160),
    ("res/mipmap-hdpi-v4/ic_launcher.png", 72, 240),
    ("res/mipmap-xhdpi-v4/ic_launcher.png", 96, 320),
    ("res/mipmap-xxhdpi-v4/ic_launcher.png", 144, 480),
    ("res/mipmap-xxxhdpi-v4/ic_launcher.png", 192, 640),
]


# ---------------------------------------------------------------------------
# Pure-Python Kuomintang Blue Sky with a White Sun Icon Renderer
# ---------------------------------------------------------------------------
def render_kmt_png(size: int) -> bytes:
    """Render an anti-aliased size x size RGBA PNG of the Kuomintang emblem."""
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
                    sd_box = math.hypot(max(ax, 0.0), max(ay, 0.0)) + min(max(ax, ay), 0.0) - corner_r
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
                        if u >= x0 * 0.98 and u <= x1:
                            t = (u - x0) / (x1 - x0)
                            if v <= y0 * (1.0 - t):
                                is_white = True

                    a_sum += 255.0
                    if is_white:
                        r_sum += 255.0
                        g_sum += 255.0
                        b_sum += 255.0
                    else:
                        r_sum += 0.0
                        g_sum += 0.0
                        b_sum += 149.0

            idx = (py * size + px) * 4
            if a_sum > 0.0:
                rgba[idx] = min(255, int(r_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 1] = min(255, int(g_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 2] = min(255, int(b_sum / a_sum * 255.0 + 0.5))
                rgba[idx + 3] = min(255, int(a_sum * inv_samples + 0.5))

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


# ---------------------------------------------------------------------------
# Pure-Python Android Binary resources.arsc & AXML Patcher
# ---------------------------------------------------------------------------
def build_utf16_string_pool(strings: list[str]) -> bytes:
    """Build a valid 4-byte-aligned ResStringPool chunk in UTF-16LE format."""
    offsets: list[int] = []
    blob = bytearray()
    for s in strings:
        offsets.append(len(blob))
        enc = s.encode("utf-16-le")
        u16_len = len(enc) // 2
        if u16_len >= 0x8000:
            blob.extend(struct.pack(">HH", 0x8000 | (u16_len >> 16), u16_len & 0xFFFF))
        else:
            blob.extend(struct.pack("<H", u16_len))
        blob.extend(enc)
        blob.extend(b"\x00\x00")

    while len(blob) % 4 != 0:
        blob.append(0)

    header_size = 28
    strings_start = header_size + len(strings) * 4
    total_size = strings_start + len(blob)
    hdr = struct.pack(
        "<HHIIIIII",
        0x0001,        # RES_STRING_POOL_TYPE
        header_size,
        total_size,
        len(strings),  # stringCount
        0,             # styleCount
        0,             # flags (UTF-16LE)
        strings_start,
        0,             # stylesStart
    )
    off_table = struct.pack(f"<{len(offsets)}I", *offsets) if offsets else b""
    return hdr + off_table + bytes(blob)


def build_resources_arsc() -> bytes:
    """
    Build valid Android binary resources.arsc mapping @mipmap/ic_launcher (0x7f010000)
    to our 5 density-qualified Kuomintang emblem PNG paths.
    """
    global_pool = build_utf16_string_pool([path for path, _, _ in MIPMAP_SPECS])
    type_pool = build_utf16_string_pool(["mipmap"])
    key_pool = build_utf16_string_pool(["ic_launcher"])

    # ResTable_typeSpec (type 0x0202, headerSize=16, id=1, entryCount=1)
    type_spec = struct.pack("<HHIBBHI", 0x0202, 16, 20, 1, 0, 0, 1) + struct.pack("<I", 0x00000100)

    # ResTable_type chunks (one per density)
    type_chunks: list[bytes] = []
    for idx, (_, _, density) in enumerate(MIPMAP_SPECS):
        config = bytearray(64)
        struct.pack_into("<I", config, 0, 64)       # size
        struct.pack_into("<H", config, 14, density) # screenType.density
        struct.pack_into("<H", config, 24, 4)       # version.sdkVersion = v4

        entry_data = (
            struct.pack("<I", 0)                    # entriesOffsets[0] = 0
            + struct.pack("<HHI", 8, 0, 0)          # ResTable_entry (size=8, flags=0, key=0 'ic_launcher')
            + struct.pack("<HBBI", 8, 0, 0x03, idx) # Res_value (TYPE_STRING=3, global string idx)
        )
        hdr_size = 20 + len(config)                 # 84 bytes
        entries_start = hdr_size + 4                # 88 bytes
        total_sz = entries_start + len(entry_data)
        t_hdr = struct.pack("<HHIBBHII", 0x0201, hdr_size, total_sz, 1, 0, 0, 1, entries_start)
        type_chunks.append(t_hdr + bytes(config) + entry_data)

    # ResTable_package (type 0x0200, headerSize=288, id=0x7f)
    pkg_hdr_size = 288
    pkg_name_utf16 = "com.siheyuan.app".encode("utf-16-le").ljust(256, b"\x00")
    type_strings_off = pkg_hdr_size
    key_strings_off = type_strings_off + len(type_pool)
    pkg_body = type_pool + key_pool + type_spec + b"".join(type_chunks)
    pkg_total_size = pkg_hdr_size + len(pkg_body)
    pkg_hdr = struct.pack(
        "<HHII256sIIIII",
        0x0200,           # RES_TABLE_PACKAGE_TYPE
        pkg_hdr_size,
        pkg_total_size,
        0x7F,             # package id
        pkg_name_utf16,
        type_strings_off,
        1,                # lastPublicType
        key_strings_off,
        1,                # lastPublicKey
        0,                # typeIdOffset
    )
    pkg_chunk = pkg_hdr + pkg_body

    table_total_size = 12 + len(global_pool) + len(pkg_chunk)
    table_hdr = struct.pack("<HHII", 0x0002, 12, table_total_size, 1)
    return table_hdr + global_pool + pkg_chunk


def _read_axml_strings(axml: bytes, off: int) -> tuple[list[str], int]:
    _, _, csz = struct.unpack_from("<HHI", axml, off)
    sc, _, flags, sstart, _ = struct.unpack_from("<IIIII", axml, off + 8)
    offsets = struct.unpack_from(f"<{sc}I", axml, off + 28)
    is_utf8 = bool(flags & (1 << 8))
    strings: list[str] = []
    for o in offsets:
        p = off + sstart + o
        if is_utf8:
            u16l = axml[p]
            p += 1
            if u16l & 0x80:
                p += 1
            u8l = axml[p]
            p += 1
            if u8l & 0x80:
                u8l = ((u8l & 0x7F) << 8) | axml[p]
                p += 1
            strings.append(axml[p : p + u8l].decode("utf-8", "strict"))
        else:
            u16l = struct.unpack_from("<H", axml, p)[0]
            p += 2
            strings.append(axml[p : p + u16l * 2].decode("utf-16-le", "strict"))
    return strings, off + csz


def patch_manifest_icon(manifest_bin: bytes) -> bytes:
    """
    Inject android:icon="@mipmap/ic_launcher" (0x7f010000) into <application> inside
    binary AndroidManifest.xml. Idempotent if 0x01010002 is already present.
    """
    ftype, fhdr_sz, _ = struct.unpack_from("<HHI", manifest_bin, 0)
    if ftype != 0x0003:
        raise RuntimeError("Invalid AXML AndroidManifest.xml header")

    strings, next_off = _read_axml_strings(manifest_bin, fhdr_sz)

    # Read RES_XML_RESOURCE_MAP_TYPE (0x0180)
    rm_type, _, rm_csz = struct.unpack_from("<HHI", manifest_bin, next_off)
    if rm_type != 0x0180:
        raise RuntimeError("Expected RES_XML_RESOURCE_MAP_TYPE in AndroidManifest.xml")
    res_map = list(struct.unpack_from(f"<{(rm_csz - 8) // 4}I", manifest_bin, next_off + 8))
    nodes_start = next_off + rm_csz

    # Check if icon resource attribute already exists in res_map and on <application>
    if ATTR_ICON_RES_ID in res_map:
        icon_str_idx = res_map.index(ATTR_ICON_RES_ID)
        insert_idx = None
    else:
        # Insert right after existing ResMap entries so 1:1 mapping holds for [0..len(res_map)]
        insert_idx = len(res_map)
        icon_str_idx = insert_idx
        res_map.append(ATTR_ICON_RES_ID)
        strings.insert(insert_idx, "icon")

    def remap_idx(idx: int) -> int:
        if idx == 0xFFFFFFFF or insert_idx is None:
            return idx
        return idx + 1 if idx >= insert_idx else idx

    # Parse remaining XML tree chunks & update string indices + <application> icon attribute
    android_ns_idx = strings.index("http://schemas.android.com/apk/res/android")
    app_tag_idx = strings.index("application")

    new_chunks: list[bytes] = []
    pos = nodes_start
    while pos < len(manifest_bin):
        ctype, chdr_sz, csz = struct.unpack_from("<HHI", manifest_bin, pos)
        chunk = bytearray(manifest_bin[pos : pos + csz])

        if ctype in (0x0100, 0x0101):  # START_NAMESPACE / END_NAMESPACE
            prefix, uri = struct.unpack_from("<II", chunk, 16)
            struct.pack_into("<II", chunk, 16, remap_idx(prefix), remap_idx(uri))
        elif ctype == 0x0103:         # END_TAG
            ns, name = struct.unpack_from("<II", chunk, 16)
            struct.pack_into("<II", chunk, 16, remap_idx(ns), remap_idx(name))
        elif ctype == 0x0104:         # TEXT
            name_i = struct.unpack_from("<I", chunk, 16)[0]
            struct.pack_into("<I", chunk, 16, remap_idx(name_i))
        elif ctype == 0x0102:         # START_TAG
            ns, name, attr_start, attr_sz, attr_cnt, id_i, cls_i, sty_i = struct.unpack_from(
                "<IIHHHHHH", chunk, 16
            )
            ns_r = remap_idx(ns)
            name_r = remap_idx(name)
            struct.pack_into("<II", chunk, 16, ns_r, name_r)

            attrs: list[tuple[int, int, int, int, int, int, int]] = []
            has_icon = False
            for a in range(attr_cnt):
                ap = 16 + attr_start + a * attr_sz
                ans, aname, araw, asz, az, atype, adata = struct.unpack_from("<IIIHBBi", chunk, ap)
                ans_r = remap_idx(ans)
                aname_r = remap_idx(aname)
                araw_r = remap_idx(araw)
                adata_r = remap_idx(adata & 0xFFFFFFFF) if atype == 0x03 else (adata & 0xFFFFFFFF)
                if aname_r == icon_str_idx:
                    has_icon = True
                    atype = 0x01
                    adata_r = RES_ICON_ID
                    araw_r = 0xFFFFFFFF
                attrs.append((ans_r, aname_r, araw_r, asz, az, atype, adata_r))

            if name_r == app_tag_idx and not has_icon:
                attrs.append((android_ns_idx, icon_str_idx, 0xFFFFFFFF, 8, 0, 0x01, RES_ICON_ID))
                # Sort attributes by Android resource ID ascending for strict AssetManager compliance
                def attr_sort_key(item: tuple[int, int, int, int, int, int, int]) -> tuple[int, int]:
                    an_idx = item[1]
                    rid = res_map[an_idx] if an_idx < len(res_map) else 0xFFFFFFFF
                    return (rid, an_idx)
                attrs.sort(key=attr_sort_key)

            new_cnt = len(attrs)
            new_csz = 16 + attr_start + new_cnt * attr_sz
            out_tag = bytearray(chunk[: 16 + attr_start])
            struct.pack_into("<I", out_tag, 4, new_csz)
            struct.pack_into("<H", out_tag, 28, new_cnt)
            for ans_r, aname_r, araw_r, asz, az, atype, adata_r in attrs:
                out_tag.extend(
                    struct.pack("<IIIHBBI", ans_r, aname_r, araw_r, asz, az, atype, adata_r & 0xFFFFFFFF)
                )
            chunk = out_tag

        new_chunks.append(bytes(chunk))
        pos += csz

    new_spool = build_utf16_string_pool(strings)
    new_rmap = struct.pack("<HHI", 0x0180, 8, 8 + len(res_map) * 4) + struct.pack(
        f"<{len(res_map)}I", *res_map
    )
    body = new_spool + new_rmap + b"".join(new_chunks)
    return struct.pack("<HHI", 0x0003, 8, 8 + len(body)) + body


# ---------------------------------------------------------------------------
# APK Signature Scheme v1 + v2 Helpers
# ---------------------------------------------------------------------------
def lp32(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def b64_sha256(data: bytes) -> str:
    return base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")


def chunk_digests(data: bytes) -> list[bytes]:
    if not data:
        return [hashlib.sha256(b"\xa5" + struct.pack("<I", 0)).digest()]
    out = []
    for off in range(0, len(data), CHUNK_SIZE):
        chunk = data[off : off + CHUNK_SIZE]
        out.append(hashlib.sha256(b"\xa5" + struct.pack("<I", len(chunk)) + chunk).digest())
    return out


def compute_v2_digest(section1: bytes, section3: bytes, section4_eocd_at_sigblock: bytes) -> bytes:
    chunks = (
        chunk_digests(section1)
        + chunk_digests(section3)
        + chunk_digests(section4_eocd_at_sigblock)
    )
    h = hashlib.sha256()
    h.update(b"\x5a")
    h.update(struct.pack("<I", len(chunks)))
    for c in chunks:
        h.update(c)
    return h.digest()


def find_eocd(data: bytes) -> int:
    min_off = max(0, len(data) - 65557)
    idx = data.rfind(b"PK\x05\x06", min_off)
    if idx < 0 or len(data) - idx < 22:
        raise RuntimeError("Could not locate ZIP End of Central Directory (EOCD)")
    comment_len = struct.unpack_from("<H", data, idx + 20)[0]
    if idx + 22 + comment_len != len(data):
        raise RuntimeError("Invalid EOCD comment length")
    return idx


def main() -> None:
    if not DIST_HTML.exists():
        raise FileNotFoundError(f"Missing {DIST_HTML}. Run npm run build first.")
    if not APK_PATH.exists():
        raise FileNotFoundError(f"Missing base APK template {APK_PATH}.")

    with zipfile.ZipFile(APK_PATH, "r") as zin:
        manifest_orig = zin.read("AndroidManifest.xml")
        classes_dex = zin.read("classes.dex")

    manifest_bin = patch_manifest_icon(manifest_orig)
    resources_arsc = build_resources_arsc()
    mipmap_entries = [(path, render_kmt_png(sz)) for path, sz, _ in MIPMAP_SPECS]

    html_bytes = DIST_HTML.read_bytes()
    print(f"[APK Sync] Embedding dist/index.html ({len(html_bytes):,} bytes) + KMT launcher icons")

    # Note: resources.arsc MUST be uncompressed (ZIP_STORED) and 4-byte aligned for Android 11+
    stored_entries = [("resources.arsc", resources_arsc)]
    deflated_entries = [
        ("AndroidManifest.xml", manifest_bin),
        *mipmap_entries,
        ("assets/index.html", html_bytes),
        ("classes.dex", classes_dex),
    ]
    all_entries = stored_entries + deflated_entries

    with tempfile.TemporaryDirectory(prefix="siheyuan_apk_sign_") as tmpdir:
        tmp = Path(tmpdir)
        key_pem = tmp / "release.key.pem"
        cert_pem = tmp / "release.cert.pem"
        cert_der = tmp / "release.cert.der"
        pub_pem = tmp / "release.pub.pem"
        pub_der = tmp / "release.pub.der"

        subprocess.run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-keyout",
                str(key_pem),
                "-out",
                str(cert_pem),
                "-days",
                "10950",
                "-nodes",
                "-subj",
                "/CN=Siheyuan3D/O=Siheyuan3D/C=TW",
                "-sha256",
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        subprocess.run(["openssl", "x509", "-in", str(cert_pem), "-outform", "DER", "-out", str(cert_der)], check=True)
        subprocess.run(["openssl", "x509", "-in", str(cert_pem), "-pubkey", "-noout", "-out", str(pub_pem)], check=True)
        subprocess.run(["openssl", "pkey", "-pubin", "-in", str(pub_pem), "-outform", "DER", "-out", str(pub_der)], check=True)

        # Build JAR v1 MANIFEST.MF, SIHEYUAN.SF, and CMS DER SIHEYUAN.RSA
        mf_header = "Manifest-Version: 1.0\r\nCreated-By: Siheyuan3D APK Builder\r\n\r\n"
        mf_sections: list[tuple[str, bytes]] = []
        mf_parts = [mf_header.encode("utf-8")]
        for name, data in all_entries:
            sec = f"Name: {name}\r\nSHA-256-Digest: {b64_sha256(data)}\r\n\r\n".encode("utf-8")
            mf_sections.append((name, sec))
            mf_parts.append(sec)
        manifest_mf = b"".join(mf_parts)

        sf_lines = [
            "Signature-Version: 1.0",
            "Created-By: Siheyuan3D APK Builder",
            f"SHA-256-Digest-Manifest: {b64_sha256(manifest_mf)}",
            "X-Android-APK-Signed: 2",
            "",
        ]
        sf_parts = [("\r\n".join(sf_lines) + "\r\n").encode("utf-8")]
        for name, sec in mf_sections:
            sf_parts.append(f"Name: {name}\r\nSHA-256-Digest: {b64_sha256(sec)}\r\n\r\n".encode("utf-8"))
        siheyuan_sf = b"".join(sf_parts)

        sf_file = tmp / "SIHEYUAN.SF"
        rsa_file = tmp / "SIHEYUAN.RSA"
        sf_file.write_bytes(siheyuan_sf)
        subprocess.run(
            [
                "openssl",
                "cms",
                "-sign",
                "-binary",
                "-noattr",
                "-md",
                "sha256",
                "-in",
                str(sf_file),
                "-signer",
                str(cert_pem),
                "-inkey",
                str(key_pem),
                "-outform",
                "DER",
                "-out",
                str(rsa_file),
            ],
            check=True,
        )
        siheyuan_rsa = rsa_file.read_bytes()

        # Write base ZIP keeping resources.arsc STORED & 4-byte aligned
        unsigned_zip = tmp / "v1_signed.apk"
        with zipfile.ZipFile(unsigned_zip, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zout:
            for name, data in stored_entries:
                zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_STORED
                # Calculate exact data start offset to pad extra field cleanly to 4-byte alignment
                cur_pos = zout.fp.tell()
                data_start = cur_pos + 30 + len(name.encode("utf-8"))
                pad = (4 - (data_start % 4)) % 4
                if pad:
                    zi.extra = b"\x00" * pad
                zout.writestr(zi, data)

            for name, data in deflated_entries:
                zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                zout.writestr(zi, data)

            for name, data in [
                ("META-INF/MANIFEST.MF", manifest_mf),
                ("META-INF/SIHEYUAN.SF", siheyuan_sf),
                ("META-INF/SIHEYUAN.RSA", siheyuan_rsa),
            ]:
                zi = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
                zi.compress_type = zipfile.ZIP_DEFLATED
                zout.writestr(zi, data)

        zip_bytes = unsigned_zip.read_bytes()

        # Apply Android APK Signature Scheme v2
        eocd_off = find_eocd(zip_bytes)
        cd_size, cd_off = struct.unpack_from("<II", zip_bytes, eocd_off + 12)
        if cd_off + cd_size != eocd_off:
            raise RuntimeError("Central directory does not end directly at EOCD")

        section1 = zip_bytes[:cd_off]
        section3 = zip_bytes[cd_off:eocd_off]
        section4 = zip_bytes[eocd_off:]

        top_digest = compute_v2_digest(section1, section3, section4)

        digests_seq = lp32(lp32(struct.pack("<I", SIG_RSA_PKCS1_V1_5_SHA256) + lp32(top_digest)))
        certs_seq = lp32(lp32(cert_der.read_bytes()))
        attrs_seq = lp32(b"")
        signed_data = digests_seq + certs_seq + attrs_seq

        signed_data_file = tmp / "v2_signed_data.bin"
        v2_sig_file = tmp / "v2_sig.bin"
        signed_data_file.write_bytes(signed_data)
        subprocess.run(
            ["openssl", "dgst", "-sha256", "-sign", str(key_pem), "-out", str(v2_sig_file), str(signed_data_file)],
            check=True,
        )
        v2_sig = v2_sig_file.read_bytes()

        signatures_seq = lp32(lp32(struct.pack("<I", SIG_RSA_PKCS1_V1_5_SHA256) + lp32(v2_sig)))
        pubkey_bytes = pub_der.read_bytes()
        signer_blob = lp32(signed_data) + signatures_seq + lp32(pubkey_bytes)
        v2_block_value = lp32(lp32(signer_blob))
        v2_pair = struct.pack("<QI", 4 + len(v2_block_value), APK_SIG_V2_BLOCK_ID) + v2_block_value

        pairs = v2_pair
        raw_total = 8 + len(pairs) + 8 + 16
        rem = raw_total % 4096
        if rem != 0:
            pad_needed = 4096 - rem
            if pad_needed < 12:
                pad_needed += 4096
            pad_val_len = pad_needed - 12
            pairs += struct.pack("<QI", 4 + pad_val_len, VERITY_PADDING_BLOCK_ID) + (b"\x00" * pad_val_len)

        block_size_excluding_first = len(pairs) + 8 + 16
        sig_block = (
            struct.pack("<Q", block_size_excluding_first)
            + pairs
            + struct.pack("<Q", block_size_excluding_first)
            + APK_SIG_BLOCK_MAGIC
        )

        new_cd_off = cd_off + len(sig_block)
        eocd_patched = bytearray(section4)
        struct.pack_into("<I", eocd_patched, 16, new_cd_off)

        final_apk_bytes = section1 + sig_block + section3 + bytes(eocd_patched)

        # Cryptographically self-verify ZIP + resources.arsc alignment + v1 CMS + v2 signature
        verify_apk = tmp / "verify.apk"
        verify_apk.write_bytes(final_apk_bytes)

        with zipfile.ZipFile(verify_apk, "r") as zchk:
            bad = zchk.testzip()
            if bad is not None:
                raise RuntimeError(f"ZIP integrity check failed on {bad}")
            assert zchk.read("assets/index.html") == html_bytes, "assets/index.html mismatch"
            arsc_info = zchk.getinfo("resources.arsc")
            assert arsc_info.compress_type == zipfile.ZIP_STORED, "resources.arsc must be STORED"
            # Verify 4-byte alignment of resources.arsc data payload inside ZIP
            lfn_len, ext_len = struct.unpack_from("<HH", final_apk_bytes, arsc_info.header_offset + 26)
            arsc_data_off = arsc_info.header_offset + 30 + lfn_len + ext_len
            assert arsc_data_off % 4 == 0, f"resources.arsc not 4-byte aligned ({arsc_data_off})"
            assert zchk.read(arsc_info) == resources_arsc

            chk_sf = tmp / "chk.sf"
            chk_rsa = tmp / "chk.rsa"
            chk_sf.write_bytes(zchk.read("META-INF/SIHEYUAN.SF"))
            chk_rsa.write_bytes(zchk.read("META-INF/SIHEYUAN.RSA"))

        subprocess.run(
            [
                "openssl", "cms", "-verify", "-binary", "-noverify", "-inform", "DER",
                "-in", str(chk_rsa), "-content", str(chk_sf), "-out", os.devnull,
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        v_eocd_off = find_eocd(final_apk_bytes)
        _, v_cd_off = struct.unpack_from("<II", final_apk_bytes, v_eocd_off + 12)
        assert final_apk_bytes[v_cd_off - 16 : v_cd_off] == APK_SIG_BLOCK_MAGIC
        v_blk_size = struct.unpack_from("<Q", final_apk_bytes, v_cd_off - 24)[0]
        v_blk_start = v_cd_off - v_blk_size - 8
        assert struct.unpack_from("<Q", final_apk_bytes, v_blk_start)[0] == v_blk_size

        v_eocd_restored = bytearray(final_apk_bytes[v_eocd_off:])
        struct.pack_into("<I", v_eocd_restored, 16, v_blk_start)
        recomputed_digest = compute_v2_digest(
            final_apk_bytes[:v_blk_start],
            final_apk_bytes[v_cd_off:v_eocd_off],
            bytes(v_eocd_restored),
        )
        assert recomputed_digest == top_digest, "APK v2 Merkle digest verification mismatch!"

        subprocess.run(
            ["openssl", "dgst", "-sha256", "-verify", str(pub_pem), "-signature", str(v2_sig_file), str(signed_data_file)],
            check=True,
            stdout=subprocess.DEVNULL,
        )

        APK_PATH.write_bytes(final_apk_bytes)
        if IDSIG_PATH.exists():
            IDSIG_PATH.unlink()

        print(
            f"[APK Sync] SUCCESS: {APK_PATH.relative_to(ROOT)} updated & verified "
            f"({len(final_apk_bytes):,} B, 5 KMT mipmaps + resources.arsc aligned, v1 + v2 valid)."
        )


if __name__ == "__main__":
    main()
