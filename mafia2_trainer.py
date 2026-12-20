#!/usr/bin/env python3
"""
Mafia II: Definitive Edition — Simple Portable Single-Player Trainer (64-bit)
Standard Library Only: ctypes, json, math, os, platform, struct, sys, threading, time, zipfile, tkinter.
Zero DLL injection, zero guessed static hex offsets, zero modal popup interruptions.
"""

from __future__ import annotations

from collections import deque
import ctypes
from dataclasses import dataclass, field
import json
import math
import os
import platform
import struct
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from typing import Callable, Deque, Dict, List, Optional, Set, Tuple

try:
    import tkinter as tk
    from tkinter import filedialog, ttk
    HAS_TK = True
except ImportError:
    tk = None  # type: ignore[assignment]
    ttk = None  # type: ignore[assignment]
    filedialog = None  # type: ignore[assignment]
    HAS_TK = False


try:
    import winsound  # type: ignore[import-not-found]
    HAS_WINSOUND = True
except ImportError:
    winsound = None  # type: ignore[assignment]
    HAS_WINSOUND = False


TARGET_PROCESS_DEFAULT = "Mafia II Definitive Edition.exe"
STEAM_RUN_URI = "steam://rungameid/1030830"
MAX_UNDO_HISTORY = 40
BULK_CHUNK_BYTES = 65_536
ALLOWED_HOTKEYS = (
    "None",
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8",
    "Num0", "Num1", "Num2", "Num3", "Num4", "Num5", "Num6", "Num7", "Num8", "Num9",
)

PRESET_HINTS: Dict[str, str] = {
    "money": "Enter your exact dollars & cents (like 142.50) and click First Scan. (Tip: open the Map in-game to refresh HUD cash.)",
    "ammo": "Enter your current magazine rounds (like 7) and click First Scan.",
    "health": "Click Start Health Scan, take damage once in-game, then click Took Damage.",
}


def play_trainer_beep(activated: bool, enabled: bool) -> None:
    """Non-blocking two-tone WeMod-style audio cue on Windows so full-screen players hear hotkey toggles."""
    if not enabled or not HAS_WINSOUND or winsound is None:
        return

    def _beep_worker() -> None:
        try:
            tones = ((740, 50), (988, 60)) if activated else ((520, 50), (392, 60))
            for freq, dur in tones:
                winsound.Beep(freq, dur)
        except RuntimeError:
            pass

    threading.Thread(target=_beep_worker, daemon=True).start()


def safe_file_name(raw: str, fallback: str = "mafia2_cheats.json") -> str:
    cleaned = "".join(
        "_" if ch in '/\\:*?"<>|' else ch
        for ch in raw
        if ord(ch) >= 32 and ord(ch) != 127 and not (0x202A <= ord(ch) <= 0x202E)
    ).strip().rstrip(".")
    if not cleaned or cleaned in (".", ".."):
        return fallback
    stem, dot, ext = cleaned.rpartition(".")
    if not dot:
        stem, ext = cleaned, ""
    if stem.upper() in {
        "CON", "PRN", "AUX", "NUL",
        *(f"COM{i}" for i in range(10)),
        *(f"LPT{i}" for i in range(10)),
    }:
        stem = f"_{stem}"
    ext_part = f".{ext}"[:48] if dot else ""
    budget = max(1, 200 - len(ext_part.encode("utf-8")))
    encoded_stem = stem.encode("utf-8")[:budget].decode("utf-8", errors="ignore")
    return f"{encoded_stem}{ext_part}" or fallback


def parse_value_input(raw_text: str, data_type: str) -> float:
    cleaned = raw_text.strip().replace("$", "").replace(",", "")
    if not cleaned:
        raise ValueError("Enter a number first.")
    val = float(cleaned)
    if not math.isfinite(val):
        raise ValueError("Enter a valid finite number.")
    if data_type == "money_cents":
        if val < 0 or val > 20_000_000:
            raise ValueError("Enter an amount between 0.00 and 20,000,000.00.")
        return float(int(round(val * 100.0)))
    if data_type == "int32":
        iv = int(round(val))
        if iv < -2_147_483_648 or iv > 2_147_483_647:
            raise ValueError("Whole number out of 32-bit range.")
        return float(iv)
    return val


def format_display_value(raw_val: Optional[float], data_type: str) -> str:
    if raw_val is None or not math.isfinite(raw_val):
        return "--"
    if data_type == "money_cents":
        return f"${int(round(raw_val)) / 100.0:.2f}"
    if data_type == "int32":
        return f"{int(round(raw_val))}"
    return f"{raw_val:.1f}"


def is_safe_before_freeze_write(kind: str, live_val: Optional[float]) -> bool:
    """Anti-crash loading-screen guard: verify live memory before every 50ms freeze write."""
    if live_val is None or not math.isfinite(live_val) or math.isnan(live_val):
        return False
    if kind == "health":
        return 0.0 <= live_val <= 100_000.0
    if kind == "money":
        return -1_000_000.0 <= live_val <= 2_000_000_000.0
    if kind == "ammo":
        return 0.0 <= live_val <= 99_999.0
    return True


def compile_optional_trainer_lua(god_mode: bool, unlimited_ammo: bool, money_dollars: float) -> str:
    cents = max(0, int(round(money_dollars * 100.0)))
    god_lit = "true" if god_mode else "false"
    ammo_lit = "true" if unlimited_ammo else "false"
    lines = [
        "-- Mafia II: Definitive Edition — Optional Plain-Text Lua Script",
        "local Trainer = {}",
        "function Trainer.Apply()",
        "  if game == nil or game.game == nil then return false end",
        "  local player = game.game:GetActivePlayer()",
        "  if player == nil then return false end",
        f"  if player.SetDemigod then player:SetDemigod({god_lit}) end",
        f"  if player.SetImmortal then player:SetImmortal({god_lit}) end",
        f"  if player.InventorySetUnlimitedAmmo then player:InventorySetUnlimitedAmmo({ammo_lit}) end",
    ]
    if cents > 0:
        lines.append(f"  if player.InventoryAddMoney then player:InventoryAddMoney({cents}) end")
    lines.extend([
        "  return true",
        "end",
        "function Trainer.UnfreezeAll()",
        "  if game == nil or game.game == nil then return false end",
        "  local player = game.game:GetActivePlayer()",
        "  if player == nil then return false end",
        "  if player.SetDemigod then player:SetDemigod(false) end",
        "  if player.SetImmortal then player:SetImmortal(false) end",
        "  if player.InventorySetUnlimitedAmmo then player:InventorySetUnlimitedAmmo(false) end",
        "  return true",
        "end",
        "Trainer.Apply()",
        "return Trainer",
        "",
    ])
    return "\n".join(lines)


# ===========================================================================
# Cross-Platform Process Memory Backends (Windows Kernel32 / Linux / Practice)
# ===========================================================================

class MemoryBackendBase:
    def list_processes(self) -> List[Tuple[int, str]]:
        return []

    def attach(self, process_filter: str = TARGET_PROCESS_DEFAULT) -> Tuple[bool, str]:
        return False, "Waiting for Mafia II"

    def is_alive(self) -> bool:
        return False

    def detach(self) -> None:
        pass

    def poll_pressed_hotkeys(self) -> Set[str]:
        return set()

    def regions(self) -> List[Tuple[int, int]]:
        return []

    def read_chunk(self, address: int, size: int) -> Optional[bytes]:
        return None

    def write_chunk(self, address: int, payload: bytes) -> bool:
        return False


class PracticeMemoryBackend(MemoryBackendBase):
    """Deterministic in-memory practice target used when --practice or --self-test is run."""

    def __init__(self) -> None:
        self.base_addr = 0x000001F4A8200000
        self.buf = bytearray(4096)
        self.wallet_off = 0x900
        self.ammo_off = 0x908
        self.health_off = 0x914
        self.attached = True
        self.simulated_keys_down: Set[str] = set()
        self._seed()

    def _seed(self) -> None:
        for off in range(0, len(self.buf), 4):
            struct.pack_into("<i", self.buf, off, (off * 17) & 0x3FFF)
        # Realistic decoy addresses so First Scan -> Next Scan narrows cleanly
        struct.pack_into("<i", self.buf, 0x120, 14250)
        struct.pack_into("<i", self.buf, 0x240, 7)
        struct.pack_into("<f", self.buf, 0x380, 720.0)
        # Active player values
        struct.pack_into("<i", self.buf, self.wallet_off, 14250)  # $142.50
        struct.pack_into("<i", self.buf, self.ammo_off, 7)        # 7 rounds
        struct.pack_into("<f", self.buf, self.health_off, 720.0)  # 720.0 HP

    def list_processes(self) -> List[Tuple[int, str]]:
        return [(10308, TARGET_PROCESS_DEFAULT)]

    def attach(self, process_filter: str = TARGET_PROCESS_DEFAULT) -> Tuple[bool, str]:
        lower = process_filter.lower()
        self.attached = "launcher.exe" not in lower and (
            TARGET_PROCESS_DEFAULT.lower() in lower or "mafia" in lower
        )
        return self.attached, ("Attached to Mafia II (Practice)" if self.attached else "Waiting for Mafia II")

    def is_alive(self) -> bool:
        return self.attached

    def detach(self) -> None:
        self.attached = False

    def poll_pressed_hotkeys(self) -> Set[str]:
        return set(self.simulated_keys_down)

    def regions(self) -> List[Tuple[int, int]]:
        return [(self.base_addr, len(self.buf))] if self.attached else []

    def read_chunk(self, address: int, size: int) -> Optional[bytes]:
        if not self.attached:
            return None
        off = address - self.base_addr
        if 0 <= off and off + size <= len(self.buf):
            return bytes(self.buf[off:off + size])
        return None

    def write_chunk(self, address: int, payload: bytes) -> bool:
        if not self.attached:
            return False
        off = address - self.base_addr
        if 0 <= off and off + len(payload) <= len(self.buf):
            self.buf[off:off + len(payload)] = payload
            return True
        return False

    def simulate_spend_money(self, cents: int = 250) -> None:
        cur = struct.unpack_from("<i", self.buf, self.wallet_off)[0]
        struct.pack_into("<i", self.buf, self.wallet_off, max(0, cur - cents))

    def simulate_fire_ammo(self) -> None:
        cur = struct.unpack_from("<i", self.buf, self.ammo_off)[0]
        struct.pack_into("<i", self.buf, self.ammo_off, max(0, cur - 1))

    def simulate_take_damage(self, dmg: float = 95.0) -> None:
        cur = struct.unpack_from("<f", self.buf, self.health_off)[0]
        struct.pack_into("<f", self.buf, self.health_off, max(45.0, cur - dmg))

    def simulate_loading_screen_shift(self) -> None:
        struct.pack_into("<f", self.buf, self.health_off, float("nan"))
        struct.pack_into("<i", self.buf, self.wallet_off, -99_999_999)
        struct.pack_into("<i", self.buf, self.ammo_off, 850_000)
        self.wallet_off = 0xA20
        self.ammo_off = 0xA28
        self.health_off = 0xA34
        struct.pack_into("<i", self.buf, self.wallet_off, 14250)
        struct.pack_into("<i", self.buf, self.ammo_off, 7)
        struct.pack_into("<f", self.buf, self.health_off, 720.0)


class WindowsKernel32Backend(MemoryBackendBase):
    """
    Native 64-bit Windows process backend using standard-library ctypes + kernel32/user32/advapi32.
    Follows standard GitHub Pymem/PyMemoryEditor discipline:
    - Explicit 64-bit argtypes & restype on every Win32 call (prevents 32-bit c_int pointer/HANDLE truncation)
    - SeDebugPrivilege token elevation when running as Administrator
    - GetExitCodeProcess == STILL_ACTIVE (259) liveness monitoring
    - user32.GetAsyncKeyState global hotkey polling so F1-F8 & F12 work inside Mafia II without Alt-Tabbing
    - MEM_COMMIT + (MEM_PRIVATE | MEM_IMAGE) + writable page masks, skipping Launcher.exe and MEM_MAPPED GPU pages
    """

    PROCESS_ACCESS = 0x0010 | 0x0020 | 0x0008 | 0x0400  # VM_READ | VM_WRITE | VM_OPERATION | QUERY_INFORMATION
    TH32CS_SNAPPROCESS = 0x00000002
    STILL_ACTIVE = 259
    MEM_COMMIT = 0x1000
    MEM_PRIVATE = 0x20000
    MEM_IMAGE = 0x1000000
    PAGE_NOACCESS = 0x01
    PAGE_READWRITE = 0x04
    PAGE_WRITECOPY = 0x08
    PAGE_EXECUTE_READWRITE = 0x40
    PAGE_EXECUTE_WRITECOPY = 0x80
    PAGE_GUARD = 0x100
    WRITABLE_PROTECT_MASK = PAGE_READWRITE | PAGE_WRITECOPY | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY

    VK_MAP: Dict[str, int] = {
        "F1": 0x70,
        "F2": 0x71,
        "F3": 0x72,
        "F4": 0x73,
        "F5": 0x74,
        "F6": 0x75,
        "F7": 0x76,
        "F8": 0x77,
        "Num0": 0x60,
        "Num1": 0x61,
        "Num2": 0x62,
        "Num3": 0x63,
        "Num4": 0x64,
        "Num5": 0x65,
        "Num6": 0x66,
        "Num7": 0x67,
        "Num8": 0x68,
        "Num9": 0x69,
        "F12": 0x7B,
        "END": 0x23,
    }

    def __init__(self) -> None:
        from ctypes import wintypes

        self.k32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        self.u32 = ctypes.WinDLL("user32", use_last_error=True)    # type: ignore[attr-defined]
        self.adv32 = ctypes.WinDLL("advapi32", use_last_error=True)  # type: ignore[attr-defined]
        self.handle: Optional[int] = None
        self.pid: int = 0

        class PROCESSENTRY32W(ctypes.Structure):
            _fields_ = [
                ("dwSize", wintypes.DWORD),
                ("cntUsage", wintypes.DWORD),
                ("th32ProcessID", wintypes.DWORD),
                ("th32DefaultHeapID", ctypes.c_size_t),
                ("th32ModuleID", wintypes.DWORD),
                ("cntThreads", wintypes.DWORD),
                ("th32ParentProcessID", wintypes.DWORD),
                ("pcPriClassBase", ctypes.c_long),
                ("dwFlags", wintypes.DWORD),
                ("szExeFile", wintypes.WCHAR * 260),
            ]

        class MEMORY_BASIC_INFORMATION64(ctypes.Structure):
            _fields_ = [
                ("BaseAddress", ctypes.c_ulonglong),
                ("AllocationBase", ctypes.c_ulonglong),
                ("AllocationProtect", wintypes.DWORD),
                ("__alignment1", wintypes.DWORD),
                ("RegionSize", ctypes.c_ulonglong),
                ("State", wintypes.DWORD),
                ("Protect", wintypes.DWORD),
                ("Type", wintypes.DWORD),
                ("__alignment2", wintypes.DWORD),
            ]

        self._PROCESSENTRY32W = PROCESSENTRY32W
        self._MEMORY_BASIC_INFORMATION64 = MEMORY_BASIC_INFORMATION64
        self._configure_win32_signatures()
        self._enable_se_debug_privilege()

    def _configure_win32_signatures(self) -> None:
        from ctypes import wintypes

        self.k32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
        self.k32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE

        self.k32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(self._PROCESSENTRY32W)]
        self.k32.Process32FirstW.restype = wintypes.BOOL

        self.k32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(self._PROCESSENTRY32W)]
        self.k32.Process32NextW.restype = wintypes.BOOL

        self.k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        self.k32.OpenProcess.restype = wintypes.HANDLE

        self.k32.CloseHandle.argtypes = [wintypes.HANDLE]
        self.k32.CloseHandle.restype = wintypes.BOOL

        self.k32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        self.k32.GetExitCodeProcess.restype = wintypes.BOOL

        self.k32.GetCurrentProcess.argtypes = []
        self.k32.GetCurrentProcess.restype = wintypes.HANDLE

        self.k32.VirtualQueryEx.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            ctypes.POINTER(self._MEMORY_BASIC_INFORMATION64),
            ctypes.c_size_t,
        ]
        self.k32.VirtualQueryEx.restype = ctypes.c_size_t

        self.k32.ReadProcessMemory.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_size_t,
            ctypes.POINTER(ctypes.c_size_t),
        ]
        self.k32.ReadProcessMemory.restype = wintypes.BOOL

        self.k32.WriteProcessMemory.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_size_t,
            ctypes.POINTER(ctypes.c_size_t),
        ]
        self.k32.WriteProcessMemory.restype = wintypes.BOOL

        self.u32.GetAsyncKeyState.argtypes = [ctypes.c_int]
        self.u32.GetAsyncKeyState.restype = wintypes.SHORT

    def _enable_se_debug_privilege(self) -> bool:
        """Best-effort SeDebugPrivilege enablement (standard Pymem discipline)."""
        from ctypes import wintypes

        TOKEN_ADJUST_PRIVILEGES = 0x0020
        TOKEN_QUERY = 0x0008
        SE_PRIVILEGE_ENABLED = 0x00000002

        class LUID(ctypes.Structure):
            _fields_ = [("LowPart", wintypes.DWORD), ("HighPart", wintypes.LONG)]

        class LUID_AND_ATTRIBUTES(ctypes.Structure):
            _fields_ = [("Luid", LUID), ("Attributes", wintypes.DWORD)]

        class TOKEN_PRIVILEGES(ctypes.Structure):
            _fields_ = [("PrivilegeCount", wintypes.DWORD), ("Privileges", LUID_AND_ATTRIBUTES * 1)]

        try:
            self.adv32.OpenProcessToken.argtypes = [
                wintypes.HANDLE,
                wintypes.DWORD,
                ctypes.POINTER(wintypes.HANDLE),
            ]
            self.adv32.OpenProcessToken.restype = wintypes.BOOL
            self.adv32.LookupPrivilegeValueW.argtypes = [
                wintypes.LPCWSTR,
                wintypes.LPCWSTR,
                ctypes.POINTER(LUID),
            ]
            self.adv32.LookupPrivilegeValueW.restype = wintypes.BOOL
            self.adv32.AdjustTokenPrivileges.argtypes = [
                wintypes.HANDLE,
                wintypes.BOOL,
                ctypes.POINTER(TOKEN_PRIVILEGES),
                wintypes.DWORD,
                ctypes.c_void_p,
                ctypes.c_void_p,
            ]
            self.adv32.AdjustTokenPrivileges.restype = wintypes.BOOL

            h_token = wintypes.HANDLE()
            if not self.adv32.OpenProcessToken(
                self.k32.GetCurrentProcess(),
                TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY,
                ctypes.byref(h_token),
            ):
                return False
            try:
                luid = LUID()
                if not self.adv32.LookupPrivilegeValueW(None, "SeDebugPrivilege", ctypes.byref(luid)):
                    return False
                tp = TOKEN_PRIVILEGES()
                tp.PrivilegeCount = 1
                tp.Privileges[0].Luid = luid
                tp.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED
                return bool(
                    self.adv32.AdjustTokenPrivileges(h_token, False, ctypes.byref(tp), 0, None, None)
                )
            finally:
                self.k32.CloseHandle(h_token)
        except OSError:
            return False

    def list_processes(self) -> List[Tuple[int, str]]:
        invalid_handle = ctypes.c_void_p(-1).value
        snap = self.k32.CreateToolhelp32Snapshot(self.TH32CS_SNAPPROCESS, 0)
        if not snap or snap == invalid_handle:
            return []
        results: List[Tuple[int, str]] = []
        try:
            entry = self._PROCESSENTRY32W()
            entry.dwSize = ctypes.sizeof(self._PROCESSENTRY32W)
            if self.k32.Process32FirstW(snap, ctypes.byref(entry)):
                while True:
                    results.append((int(entry.th32ProcessID), str(entry.szExeFile)))
                    if not self.k32.Process32NextW(snap, ctypes.byref(entry)):
                        break
        finally:
            self.k32.CloseHandle(snap)
        return results

    def attach(self, process_filter: str = TARGET_PROCESS_DEFAULT) -> Tuple[bool, str]:
        self.detach()
        if ctypes.sizeof(ctypes.c_void_p) != 8:
            return False, "Install 64-bit Python 3 (32-bit Python cannot scan 64-bit Mafia II)"
        needle = process_filter.lower()
        matched = next(
            (
                (pid, name)
                for pid, name in self.list_processes()
                if "launcher.exe" not in name.lower() and needle in name.lower()
            ),
            None,
        )
        if matched is None:
            return False, "Waiting for Mafia II"
        pid, _ = matched
        handle = self.k32.OpenProcess(self.PROCESS_ACCESS, False, pid)
        if not handle:
            return False, "Run Launch_Trainer_Windows.bat as Administrator"
        self.handle = int(handle)
        self.pid = pid
        return True, "Attached to Mafia II"

    def is_alive(self) -> bool:
        if not self.handle:
            return False
        from ctypes import wintypes

        code = wintypes.DWORD(0)
        ok = self.k32.GetExitCodeProcess(ctypes.c_void_p(self.handle), ctypes.byref(code))
        return bool(ok and int(code.value) == self.STILL_ACTIVE)

    def detach(self) -> None:
        if self.handle:
            self.k32.CloseHandle(ctypes.c_void_p(self.handle))
            self.handle = None
            self.pid = 0

    def poll_pressed_hotkeys(self) -> Set[str]:
        down: Set[str] = set()
        for name, vk in self.VK_MAP.items():
            state = int(self.u32.GetAsyncKeyState(vk))
            if (state & 0x8000) != 0:
                down.add(name)
        return down

    def regions(self) -> List[Tuple[int, int]]:
        if not self.handle:
            return []
        out: List[Tuple[int, int]] = []
        cursor = 0
        max_addr = 0x00007FFFFFFEFFFF
        mbi = self._MEMORY_BASIC_INFORMATION64()
        mbi_size = ctypes.sizeof(mbi)
        while cursor < max_addr:
            res = self.k32.VirtualQueryEx(
                ctypes.c_void_p(self.handle),
                ctypes.c_void_p(cursor),
                ctypes.byref(mbi),
                mbi_size,
            )
            if not res or mbi.RegionSize == 0:
                break
            is_commit = mbi.State == self.MEM_COMMIT
            is_guard = (mbi.Protect & (self.PAGE_GUARD | self.PAGE_NOACCESS)) != 0
            is_rw = (mbi.Protect & self.WRITABLE_PROTECT_MASK) != 0
            is_scannable_type = mbi.Type in (self.MEM_PRIVATE, self.MEM_IMAGE)
            if is_commit and not is_guard and is_rw and is_scannable_type:
                out.append((int(mbi.BaseAddress), int(mbi.RegionSize)))
            next_cursor = int(mbi.BaseAddress) + int(mbi.RegionSize)
            if next_cursor <= cursor:
                break
            cursor = next_cursor
        return out

    def read_chunk(self, address: int, size: int) -> Optional[bytes]:
        if not self.handle or size <= 0:
            return None
        buf = ctypes.create_string_buffer(size)
        read_bytes = ctypes.c_size_t(0)
        ok = self.k32.ReadProcessMemory(
            ctypes.c_void_p(self.handle),
            ctypes.c_void_p(address),
            buf,
            ctypes.c_size_t(size),
            ctypes.byref(read_bytes),
        )
        if not ok or read_bytes.value == 0:
            return None
        return buf.raw[:read_bytes.value]

    def write_chunk(self, address: int, payload: bytes) -> bool:
        if not self.handle or not payload:
            return False
        buf = ctypes.create_string_buffer(payload, len(payload))
        written = ctypes.c_size_t(0)
        ok = self.k32.WriteProcessMemory(
            ctypes.c_void_p(self.handle),
            ctypes.c_void_p(address),
            buf,
            ctypes.c_size_t(len(payload)),
            ctypes.byref(written),
        )
        return bool(ok and written.value == len(payload))


class LinuxProcMemBackend(MemoryBackendBase):
    """Native 64-bit Linux / Steam Deck (Proton/Wine) process backend via /proc/<pid>."""

    def __init__(self) -> None:
        self.pid: int = 0

    def list_processes(self) -> List[Tuple[int, str]]:
        out: List[Tuple[int, str]] = []
        if not os.path.isdir("/proc"):
            return out
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            pid = int(entry)
            try:
                with open(f"/proc/{pid}/cmdline", "rb") as f:
                    raw_cmd = f.read(4096).replace(b"\x00", b" ").decode("utf-8", errors="ignore").strip()
                if not raw_cmd:
                    with open(f"/proc/{pid}/comm", "r", encoding="utf-8", errors="ignore") as f:
                        raw_cmd = f.read().strip()
                if raw_cmd:
                    out.append((pid, raw_cmd))
            except OSError:
                continue
        return out

    def attach(self, process_filter: str = TARGET_PROCESS_DEFAULT) -> Tuple[bool, str]:
        self.detach()
        needle = process_filter.lower()
        matched = next(
            (
                (pid, cmd)
                for pid, cmd in self.list_processes()
                if "launcher.exe" not in cmd.lower() and needle in cmd.lower()
            ),
            None,
        )
        if matched is None:
            return False, "Waiting for Mafia II"
        pid, _ = matched
        if not os.access(f"/proc/{pid}/mem", os.R_OK | os.W_OK):
            return False, "Run with ptrace/mem permission to attach to Proton process"
        self.pid = pid
        return True, "Attached to Mafia II"

    def is_alive(self) -> bool:
        if self.pid <= 0 or not os.path.isdir(f"/proc/{self.pid}"):
            return False
        try:
            os.kill(self.pid, 0)
            return True
        except OSError:
            return False

    def detach(self) -> None:
        self.pid = 0

    def regions(self) -> List[Tuple[int, int]]:
        if not self.pid:
            return []
        out: List[Tuple[int, int]] = []
        try:
            with open(f"/proc/{self.pid}/maps", "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.split()
                    if len(parts) < 2 or "rw-p" not in parts[1]:
                        continue
                    bounds = parts[0].split("-")
                    if len(bounds) != 2:
                        continue
                    start = int(bounds[0], 16)
                    end = int(bounds[1], 16)
                    if end > start:
                        out.append((start, end - start))
        except OSError:
            return []
        return out

    def read_chunk(self, address: int, size: int) -> Optional[bytes]:
        if not self.pid:
            return None
        try:
            with open(f"/proc/{self.pid}/mem", "rb", buffering=0) as f:
                f.seek(address)
                return f.read(size)
        except OSError:
            return None

    def write_chunk(self, address: int, payload: bytes) -> bool:
        if not self.pid:
            return False
        try:
            with open(f"/proc/{self.pid}/mem", "r+b", buffering=0) as f:
                f.seek(address)
                written = f.write(payload)
                return written == len(payload)
        except OSError:
            return False


def create_default_os_backend() -> MemoryBackendBase:
    sys_name = platform.system()
    if sys_name == "Windows":
        return WindowsKernel32Backend()
    if sys_name == "Linux":
        return LinuxProcMemBackend()
    return MemoryBackendBase()


# ===========================================================================
# Core Trainer Controller (100% Testable Headless + Bound 1:1 to UI)
# ===========================================================================

@dataclass
class ScanHit:
    address: int
    value: float
    data_type: str


@dataclass
class ActiveCheatRow:
    cheat_id: str
    name: str
    kind: str         # "money" | "ammo" | "health" | "custom"
    data_type: str    # "money_cents" | "int32" | "float"
    address: int
    set_value_text: str
    frozen: bool = False
    hotkey: str = "None"
    needs_rescan: bool = False


@dataclass
class AdvancedSettings:
    float_tolerance: float = 0.5
    aligned_4byte: bool = True
    manual_data_type: str = "auto"  # "auto" | "money_cents" | "int32" | "float"
    pin_on_top: bool = False
    sound_fx: bool = True


@dataclass
class TrainerSnapshot:
    cheats: List[ActiveCheatRow] = field(default_factory=list)
    advanced: AdvancedSettings = field(default_factory=AdvancedSettings)


class TrainerController:
    def __init__(
        self,
        backend: Optional[MemoryBackendBase] = None,
        on_status: Optional[Callable[[str], None]] = None,
        data_dir: Optional[str] = None,
    ) -> None:
        self.backend: MemoryBackendBase = backend or create_default_os_backend()
        self.on_status = on_status
        self.root_dir = data_dir or os.path.dirname(os.path.abspath(__file__))
        self.profile_path = os.path.join(self.root_dir, "data", "mafia2_cheats.json")

        self.attached = False
        self.process_label = "Waiting for Mafia II"
        self.active_preset = "money"  # "money" | "ammo" | "health"
        self.preset_hint = PRESET_HINTS["money"]
        self.scan_hits: List[ScanHit] = []
        self.cheats: List[ActiveCheatRow] = []
        self.advanced = AdvancedSettings()
        self.advanced_open = False

        self._undo_stack: List[str] = []
        self._redo_stack: List[str] = []
        self._stop_event = threading.Event()
        self._freeze_thread: Optional[threading.Thread] = None
        self._held_hotkeys: Set[str] = set()
        self._last_reprobe_ts: float = 0.0
        self.target_process_name: str = TARGET_PROCESS_DEFAULT
        self.last_status = "Ready"

        self.refresh_process()

    def _emit(self, message: str) -> None:
        self.last_status = message
        if self.on_status:
            self.on_status(message)

    def _serialize_state(self) -> str:
        return json.dumps({
            "cheats": [c.__dict__ for c in self.cheats],
            "advanced": self.advanced.__dict__,
        })

    def _restore_serialized(self, payload: str) -> None:
        obj = json.loads(payload)
        self.cheats = [ActiveCheatRow(**row) for row in obj.get("cheats", [])]
        adv = obj.get("advanced", {})
        self.advanced = AdvancedSettings(
            float_tolerance=float(adv.get("float_tolerance", 0.5)),
            aligned_4byte=bool(adv.get("aligned_4byte", True)),
            manual_data_type=str(adv.get("manual_data_type", "auto")),
            pin_on_top=bool(adv.get("pin_on_top", False)),
            sound_fx=bool(adv.get("sound_fx", True)),
        )

    def _push_undo(self) -> None:
        self._undo_stack.append(self._serialize_state())
        if len(self._undo_stack) > MAX_UNDO_HISTORY:
            self._undo_stack = self._undo_stack[-MAX_UNDO_HISTORY:]
        self._redo_stack.clear()

    def undo(self) -> bool:
        if not self._undo_stack:
            self._emit("Nothing to undo")
            return False
        self._redo_stack.append(self._serialize_state())
        prev = self._undo_stack.pop()
        self._restore_serialized(prev)
        self._emit("Undid last change")
        return True

    def redo(self) -> bool:
        if not self._redo_stack:
            self._emit("Nothing to redo")
            return False
        self._undo_stack.append(self._serialize_state())
        nxt = self._redo_stack.pop()
        self._restore_serialized(nxt)
        self._emit("Redid change")
        return True

    def refresh_process(self, process_name: Optional[str] = None) -> bool:
        if process_name:
            self.target_process_name = process_name
        ok, label = self.backend.attach(self.target_process_name)
        self.attached = ok
        self.process_label = label
        self._last_reprobe_ts = time.monotonic()
        return ok

    def poll_lifecycle_once(self, reprobe_interval_sec: float = 2.0) -> bool:
        """
        Detects if an attached game closed (auto-unfreezes cheats & closes handle)
        or if a waiting trainer sees Mafia II launch (auto-attaches cleanly).
        """
        if self.attached:
            if not self.backend.is_alive():
                for row in self.cheats:
                    row.frozen = False
                self.backend.detach()
                self.attached = False
                self.process_label = "Waiting for Mafia II"
                self._emit("Mafia II closed — paused cheats and waiting for relaunch")
            return self.attached

        now = time.monotonic()
        if now - self._last_reprobe_ts >= reprobe_interval_sec:
            if self.refresh_process():
                self._emit("Attached to Mafia II")
        return self.attached

    def poll_global_hotkeys_once(self) -> List[str]:
        """Rising-edge global hotkey polling (GetAsyncKeyState on Windows) so F1-F8/F12 fire once per press in-game."""
        currently_down = self.backend.poll_pressed_hotkeys()
        newly_pressed = sorted(currently_down - self._held_hotkeys)
        self._held_hotkeys = currently_down
        fired: List[str] = []
        for key_name in newly_pressed:
            if self.trigger_hotkey(key_name):
                fired.append(key_name)
        return fired

    def effective_data_type(self) -> str:
        if self.advanced.manual_data_type != "auto":
            return self.advanced.manual_data_type
        if self.active_preset == "money":
            return "money_cents"
        if self.active_preset == "ammo":
            return "int32"
        return "float"

    def select_preset(self, preset: str) -> str:
        if preset not in PRESET_HINTS:
            raise ValueError(f"Unknown preset: {preset}")
        self.active_preset = preset
        self.advanced.manual_data_type = "auto"
        self.preset_hint = PRESET_HINTS[preset]
        self.reset_scan(silent=True)
        self._emit(f"Selected {preset.capitalize()} finder")
        return self.preset_hint

    def read_typed(self, address: int, data_type: str) -> Optional[float]:
        raw = self.backend.read_chunk(address, 4)
        if not raw or len(raw) < 4:
            return None
        if data_type == "float":
            return float(struct.unpack("<f", raw)[0])
        return float(struct.unpack("<i", raw)[0])

    def write_typed(self, address: int, value_text: str, data_type: str) -> bool:
        val = parse_value_input(value_text, data_type)
        payload = (
            struct.pack("<f", float(val))
            if data_type == "float"
            else struct.pack("<i", int(round(val)))
        )
        return self.backend.write_chunk(address, payload)

    def submit_scan_enter(self, query_text: str) -> List[ScanHit]:
        """Pressing Enter in the scan box runs First Scan or Next Scan automatically."""
        if not self.scan_hits:
            return self.first_scan(query_text)
        return self.next_scan(query_text, mode="exact")

    def first_scan(self, query_text: str = "") -> List[ScanHit]:
        dtype = self.effective_data_type()
        step = 4 if self.advanced.aligned_4byte else 1
        hits: List[ScanHit] = []

        exact_int_needle: Optional[bytes] = None
        exact_int_val: float = 0.0
        if self.active_preset == "health" and not query_text.strip() and dtype == "float":
            low, high = 50.0, 1000.0
        else:
            target = parse_value_input(query_text, dtype)
            tol = self.advanced.float_tolerance if dtype == "float" else 0.0
            low, high = target - tol, target + tol
            if dtype != "float":
                exact_iv = int(round(target))
                exact_int_needle = struct.pack("<i", exact_iv)
                exact_int_val = float(exact_iv)

        for base, region_len in self.backend.regions():
            offset = 0
            while offset + 4 <= region_len:
                to_read = min(BULK_CHUNK_BYTES, region_len - offset)
                chunk = self.backend.read_chunk(base + offset, to_read)
                if chunk and len(chunk) >= 4:
                    if exact_int_needle is not None:
                        # C-speed bytes.find (> 3 GB/s) for exact Int32 & Money-cents scans
                        pos = chunk.find(exact_int_needle, 0)
                        while pos != -1:
                            if step == 1 or ((offset + pos) % 4 == 0):
                                hits.append(ScanHit(base + offset + pos, exact_int_val, dtype))
                            pos = chunk.find(exact_int_needle, pos + 1)
                    else:
                        limit = len(chunk) - 4
                        idx = 0
                        while idx <= limit:
                            v = float(struct.unpack_from("<f", chunk, idx)[0])
                            if math.isfinite(v) and low <= v <= high:
                                hits.append(ScanHit(base + offset + idx, v, dtype))
                            idx += step

                # Overlap 3 bytes on unaligned scans so 4-byte values straddling a 64KB chunk boundary aren't missed
                if step == 1 and (offset + to_read < region_len) and to_read > 3:
                    offset += to_read - 3
                else:
                    offset += to_read

        self.scan_hits = hits
        self._emit(f"Found {len(hits)} matching address{'es' if len(hits) != 1 else ''}")
        return hits

    def next_scan(self, query_text: str = "", mode: str = "exact") -> List[ScanHit]:
        if not self.scan_hits:
            return self.first_scan(query_text)
        dtype = self.effective_data_type()
        tol = self.advanced.float_tolerance if dtype == "float" else 0.0
        target = parse_value_input(query_text, dtype) if mode == "exact" else 0.0

        narrowed: List[ScanHit] = []
        for prev in self.scan_hits:
            cur = self.read_typed(prev.address, dtype)
            if cur is None or not math.isfinite(cur):
                continue
            if mode == "decreased":
                matched = cur < prev.value - (1e-4 if dtype == "float" else 0.5)
            elif mode == "increased":
                matched = cur > prev.value + (1e-4 if dtype == "float" else 0.5)
            else:
                matched = (target - tol) <= cur <= (target + tol)
            if matched:
                narrowed.append(ScanHit(prev.address, cur, dtype))

        self.scan_hits = narrowed
        self._emit(f"Narrowed to {len(narrowed)} result{'s' if len(narrowed) != 1 else ''}")
        return narrowed

    def health_took_damage(self) -> List[ScanHit]:
        return self.next_scan("", mode="decreased")

    def reset_scan(self, silent: bool = False) -> None:
        self.scan_hits = []
        if not silent:
            self._emit("Scan reset")

    def add_candidate_to_cheats(self, hit_index: int, custom_name: Optional[str] = None) -> ActiveCheatRow:
        if hit_index < 0 or hit_index >= len(self.scan_hits):
            raise IndexError("Select a scan result first.")
        hit = self.scan_hits[hit_index]
        self._push_undo()

        default_labels = {
            "money": ("Wallet Money", "5000.00"),
            "ammo": ("Infinite Ammo", f"{max(7, int(round(hit.value)))}"),
            "health": ("Infinite Health", "720.0"),
        }
        base_label, default_target = default_labels.get(
            self.active_preset,
            ("Custom Cheat", format_display_value(hit.value, hit.data_type).lstrip("$")),
        )

        existing = next((c for c in self.cheats if c.address == hit.address), None)
        if existing:
            existing.needs_rescan = False
            self._emit(f"Updated {existing.name}")
            return existing

        used_keys = {c.hotkey for c in self.cheats if c.hotkey != "None"}
        next_hotkey = next((k for k in ALLOWED_HOTKEYS[1:] if k not in used_keys), "None")

        row = ActiveCheatRow(
            cheat_id=f"cheat_{hit.address:x}",
            name=custom_name or base_label,
            kind=self.active_preset if self.active_preset in ("money", "ammo", "health") else "custom",
            data_type=hit.data_type,
            address=hit.address,
            set_value_text=default_target,
            frozen=False,
            hotkey=next_hotkey,
            needs_rescan=False,
        )
        self.cheats.append(row)
        self._emit(f"Added {row.name} ({row.hotkey})")
        return row

    def rename_cheat(self, cheat_id: str, new_name: str) -> bool:
        cleaned = new_name.strip()
        if not cleaned:
            return False
        for row in self.cheats:
            if row.cheat_id == cheat_id and row.name != cleaned:
                self._push_undo()
                row.name = cleaned[:64]
                self._emit(f"Renamed to {row.name}")
                return True
        return False

    def set_cheat_value(self, cheat_id: str, new_value_text: str) -> bool:
        row = next((c for c in self.cheats if c.cheat_id == cheat_id), None)
        if not row:
            return False
        live = self.read_typed(row.address, row.data_type)
        if not is_safe_before_freeze_write(row.kind, live):
            row.frozen = False
            row.needs_rescan = True
            self._emit("Loading screen detected — re-scan this cheat first")
            return False
        if not self.write_typed(row.address, new_value_text, row.data_type):
            self._emit("Could not write value to Mafia II")
            return False
        self._push_undo()
        row.set_value_text = new_value_text.strip().lstrip("$")
        self._emit(f"Set {row.name} to {row.set_value_text}")
        return True

    def bump_cheat_value(self, cheat_id: str) -> bool:
        """WeMod-style 1-click quick step boost (+$1,000 money, +30 ammo, +100 health/custom)."""
        row = next((c for c in self.cheats if c.cheat_id == cheat_id), None)
        if not row:
            return False
        live = self.read_typed(row.address, row.data_type)
        if live is None or not is_safe_before_freeze_write(row.kind, live):
            row.frozen = False
            row.needs_rescan = True
            self._emit("Loading screen detected — re-scan this cheat first")
            return False
        if row.data_type == "money_cents":
            next_text = f"{min(20_000_000.0, (live / 100.0) + 1000.0):.2f}"
        elif row.data_type == "int32":
            step = 30 if row.kind == "ammo" else 100
            next_text = f"{min(99_999, int(round(live)) + step)}"
        else:
            next_text = f"{min(99_999.0, live + 100.0):.1f}"
        ok = self.set_cheat_value(cheat_id, next_text)
        if ok:
            play_trainer_beep(True, self.advanced.sound_fx)
        return ok

    def toggle_freeze(self, cheat_id: str) -> bool:
        row = next((c for c in self.cheats if c.cheat_id == cheat_id), None)
        if not row:
            return False
        if not row.frozen:
            live = self.read_typed(row.address, row.data_type)
            if not is_safe_before_freeze_write(row.kind, live):
                row.needs_rescan = True
                self._emit("Loading screen detected — re-scan before freezing")
                return False
            self.write_typed(row.address, row.set_value_text, row.data_type)
        self._push_undo()
        row.frozen = not row.frozen
        if row.frozen:
            row.needs_rescan = False
        play_trainer_beep(row.frozen, self.advanced.sound_fx)
        self._emit(f"{row.name}: {'Freeze ON' if row.frozen else 'Freeze OFF'}")
        return row.frozen

    def set_hotkey(self, cheat_id: str, hotkey: str) -> bool:
        if hotkey not in ALLOWED_HOTKEYS:
            return False
        row = next((c for c in self.cheats if c.cheat_id == cheat_id), None)
        if not row:
            return False
        self._push_undo()
        if hotkey != "None":
            for other in self.cheats:
                if other.cheat_id != cheat_id and other.hotkey == hotkey:
                    other.hotkey = "None"
        row.hotkey = hotkey
        self._emit("Cleared hotkey" if hotkey == "None" else f"{row.name} hotkey set to {hotkey}")
        return True

    def trigger_hotkey(self, key_name: str) -> bool:
        if key_name in ("F12", "END"):
            self.unfreeze_all_panic()
            return True
        matched = next((c for c in self.cheats if c.hotkey == key_name), None)
        if matched:
            self.toggle_freeze(matched.cheat_id)
            return True
        return False

    def delete_cheat(self, cheat_id: str) -> bool:
        idx = next((i for i, c in enumerate(self.cheats) if c.cheat_id == cheat_id), -1)
        if idx < 0:
            return False
        self._push_undo()
        removed = self.cheats.pop(idx)
        self._emit(f"Removed {removed.name}")
        return True

    def unfreeze_all_panic(self) -> int:
        frozen_rows = [c for c in self.cheats if c.frozen]
        if frozen_rows:
            self._push_undo()
            for row in frozen_rows:
                row.frozen = False
        play_trainer_beep(False, self.advanced.sound_fx)
        self._emit("Unfroze all active cheats (F12)")
        return len(frozen_rows)

    def launch_via_steam(self) -> bool:
        """Opens steam://rungameid/1030830 using standard OS URI launcher."""
        try:
            if hasattr(os, "startfile"):
                os.startfile(STEAM_RUN_URI)  # type: ignore[attr-defined]
            elif platform.system() == "Darwin":
                import subprocess
                subprocess.Popen(["open", STEAM_RUN_URI])
            else:
                import subprocess
                subprocess.Popen(["xdg-open", STEAM_RUN_URI])
            self._emit("Launching Mafia II via Steam — wait for Main Menu before freezing")
            return True
        except OSError:
            self._emit("Could not open Steam URI — launch Mafia II from Steam directly")
            return False

    def run_freeze_tick_once(self) -> List[str]:
        """Single 50ms freeze pass with pre-write loading-screen crash guard."""
        auto_unfrozen: List[str] = []
        for row in self.cheats:
            if not row.frozen:
                continue
            live = self.read_typed(row.address, row.data_type)
            if not is_safe_before_freeze_write(row.kind, live):
                row.frozen = False
                row.needs_rescan = True
                auto_unfrozen.append(row.cheat_id)
                continue
            self.write_typed(row.address, row.set_value_text, row.data_type)
        if auto_unfrozen:
            self._emit("Loading screen detected — paused frozen cheat safely")
        return auto_unfrozen

    def start_background_freezer(self) -> None:
        if self._freeze_thread and self._freeze_thread.is_alive():
            return
        self._stop_event.clear()

        def _worker() -> None:
            while not self._stop_event.is_set():
                self.poll_lifecycle_once()
                self.poll_global_hotkeys_once()
                if self.attached:
                    self.run_freeze_tick_once()
                time.sleep(0.05)

        self._freeze_thread = threading.Thread(target=_worker, daemon=True)
        self._freeze_thread.start()

    def save_profile_atomic(self, target_path: Optional[str] = None) -> str:
        path = target_path or self.profile_path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        tmp_path = f"{path}.tmp"
        bak_path = f"{path}.bak"

        doc = {
            "version": 1,
            "game": TARGET_PROCESS_DEFAULT,
            "cheats": [c.__dict__ for c in self.cheats],
            "advanced": self.advanced.__dict__,
        }
        with open(tmp_path, "w", encoding="utf-8") as fh:
            json.dump(doc, fh, indent=2)
            fh.flush()
            os.fsync(fh.fileno())
        if os.path.exists(path):
            with open(path, "rb") as src_f, open(bak_path, "wb") as bak_f:
                bak_f.write(src_f.read())
        os.replace(tmp_path, path)
        self._emit(f"Saved {len(self.cheats)} cheat(s)")
        return path

    def load_profile_atomic(self, source_path: Optional[str] = None) -> bool:
        path = source_path or self.profile_path
        candidates = [path, f"{path}.bak"]
        for candidate in candidates:
            if not os.path.exists(candidate):
                continue
            try:
                with open(candidate, "r", encoding="utf-8") as fh:
                    doc = json.load(fh)
                self._push_undo()
                loaded: List[ActiveCheatRow] = []
                for item in doc.get("cheats", []):
                    row = ActiveCheatRow(**item)
                    row.frozen = False  # Never auto-freeze stale heap pointers on load
                    loaded.append(row)
                self.cheats = loaded
                self._emit(f"Loaded {len(loaded)} cheat(s)")
                return True
            except (OSError, ValueError, TypeError):
                continue
        self._emit("No saved cheats file found")
        return False

    def backup_saves_zip(self, custom_save_dir: Optional[str] = None, out_zip_path: Optional[str] = None) -> str:
        default_win = os.path.join(
            os.environ.get("LOCALAPPDATA", ""),
            "2K Games",
            "Mafia II Definitive Edition",
            "Saves",
        )
        save_dir = custom_save_dir or default_win
        backups_dir = os.path.join(self.root_dir, "backups")
        os.makedirs(backups_dir, exist_ok=True)
        zip_target = out_zip_path or os.path.join(backups_dir, "Mafia2DE-Saves-Backup.zip")

        with zipfile.ZipFile(zip_target, "w", compression=zipfile.ZIP_STORED) as zf:
            wrote_any = False
            if save_dir and os.path.isdir(save_dir):
                for walk_root, _, files in os.walk(save_dir):
                    for fname in sorted(files):
                        full = os.path.join(walk_root, fname)
                        rel = os.path.relpath(full, save_dir).replace("\\", "/")
                        zf.write(full, f"Saves/{rel}")
                        wrote_any = True
            if not wrote_any:
                zf.writestr(
                    "Saves/BACKUP_INFO.txt",
                    "Mafia II: Definitive Edition Save Backup Snapshot\n",
                )
        self._emit(f"Backed up saves to {os.path.basename(zip_target)}")
        return zip_target

    def export_lua_script(self, out_path: Optional[str] = None) -> str:
        god = any(c.kind == "health" and c.frozen for c in self.cheats)
        ammo = any(c.kind == "ammo" and c.frozen for c in self.cheats)
        money_row = next((c for c in self.cheats if c.kind == "money"), None)
        dollars = float(money_row.set_value_text or "5000") if money_row else 5000.0
        lua_text = compile_optional_trainer_lua(god, ammo, dollars)
        target = out_path or os.path.join(self.root_dir, "scripts", safe_file_name("trainer.lua"))
        os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
        with open(target, "w", encoding="utf-8") as fh:
            fh.write(lua_text)
        self._emit("Exported scripts/trainer.lua")
        return target

    def toggle_advanced_drawer(self) -> bool:
        self.advanced_open = not self.advanced_open
        return self.advanced_open

    def close_advanced_escape(self) -> bool:
        if self.advanced_open:
            self.advanced_open = False
            return True
        return False

    def clean_shutdown(self) -> None:
        self._stop_event.set()
        for row in self.cheats:
            row.frozen = False
        self.backend.detach()


# ===========================================================================
# Simple 2-Panel ArtCraft Dark Desktop GUI (Tkinter / TTK)
# ===========================================================================

class SimpleMafia2TrainerWindow:
    def __init__(self, controller: TrainerController) -> None:
        if not HAS_TK:
            raise RuntimeError("Tkinter GUI is not available in this headless environment.")
        self.ctrl = controller
        self._status_queue: Deque[str] = deque(maxlen=16)
        self.ctrl.on_status = self._enqueue_status

        self.root = tk.Tk()
        self.root.title("Mafia II: Definitive Edition — Trainer")
        self.root.geometry("980x600")
        self.root.configure(bg="#0b0c0e")

        self.selected_cheat_id: Optional[str] = None
        self._status_after_id: Optional[str] = None
        self._rendered_signature: Tuple[Tuple[str, bool, str], ...] = ()
        self._live_labels: Dict[str, "tk.Label"] = {}

        self._build_layout()
        self._bind_shortcuts()
        self.ctrl.start_background_freezer()
        self._schedule_live_refresh()
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _enqueue_status(self, message: str) -> None:
        self._status_queue.append(message)

    def _build_layout(self) -> None:
        # 1. Slim Top Bar
        top = tk.Frame(self.root, bg="#121417", padx=14, pady=10, highlightthickness=1, highlightbackground="#2a2e37")
        top.pack(fill=tk.X)

        self.proc_lbl = tk.Label(
            top,
            text=f"● {self.ctrl.process_label}" if self.ctrl.attached else f"○ {self.ctrl.process_label}",
            bg="#171a1f",
            fg="#e4e4e7",
            font=("Segoe UI", 9, "bold"),
            padx=10,
            pady=4,
        )
        self.proc_lbl.pack(side=tk.LEFT)

        tk.Button(
            top, text="Refresh", command=self._on_refresh_proc,
            bg="#171a1f", fg="#d4d4d8", relief=tk.FLAT, padx=8, pady=4,
        ).pack(side=tk.LEFT, padx=(6, 0))

        tk.Button(
            top, text="Play (Steam)", command=lambda: self.ctrl.launch_via_steam(),
            bg="#171a1f", fg="#d4d4d8", relief=tk.FLAT, padx=8, pady=4,
        ).pack(side=tk.LEFT, padx=(6, 0))

        tk.Button(
            top, text="Custom .exe", command=self._on_browse_custom_exe,
            bg="#171a1f", fg="#a1a1aa", relief=tk.FLAT, padx=8, pady=4,
        ).pack(side=tk.LEFT, padx=(6, 0))

        self.pin_var = tk.BooleanVar(value=self.ctrl.advanced.pin_on_top)
        tk.Checkbutton(
            top, text="Pin on Top", variable=self.pin_var, command=self._on_toggle_pin,
            bg="#121417", fg="#d4d4d8", selectcolor="#171a1f", activebackground="#121417",
        ).pack(side=tk.RIGHT, padx=(8, 0))

        self.sound_var = tk.BooleanVar(value=self.ctrl.advanced.sound_fx)
        tk.Checkbutton(
            top, text="Sound FX", variable=self.sound_var, command=self._on_toggle_sound,
            bg="#121417", fg="#d4d4d8", selectcolor="#171a1f", activebackground="#121417",
        ).pack(side=tk.RIGHT, padx=(8, 0))

        tk.Button(
            top, text="Unfreeze All (F12)", command=lambda: (self.ctrl.unfreeze_all_panic(), self._render_cheats()),
            bg="#171a1f", fg="#fcd34d", relief=tk.FLAT, padx=10, pady=4,
        ).pack(side=tk.RIGHT, padx=6)

        tk.Button(
            top, text="Backup Saves", command=lambda: self.ctrl.backup_saves_zip(),
            bg="#2d81ff", fg="#ffffff", relief=tk.FLAT, padx=12, pady=4,
        ).pack(side=tk.RIGHT, padx=6)

        # Main 2-Panel Split
        body = tk.Frame(self.root, bg="#0b0c0e", padx=14, pady=12)
        body.pack(fill=tk.BOTH, expand=True)

        # 2. Left Panel — Simple 3-Click Cheat Finder
        left = tk.Frame(body, bg="#121417", width=360, padx=12, pady=12, highlightthickness=1, highlightbackground="#2a2e37")
        left.pack(side=tk.LEFT, fill=tk.Y, padx=(0, 12))
        left.pack_propagate(False)

        tk.Label(left, text="Find a Cheat", bg="#121417", fg="#f4f4f5", font=("Segoe UI", 11, "bold")).pack(anchor="w")

        preset_row = tk.Frame(left, bg="#121417", pady=8)
        preset_row.pack(fill=tk.X)
        for key, title in (("money", "💰 Money"), ("ammo", "🔫 Ammo"), ("health", "❤️ Health")):
            tk.Button(
                preset_row, text=title, command=lambda p=key: self._on_select_preset(p),
                bg="#171a1f", fg="#f4f4f5", relief=tk.FLAT, padx=10, pady=5,
            ).pack(side=tk.LEFT, expand=True, fill=tk.X, padx=2)

        self.hint_lbl = tk.Label(
            left, text=self.ctrl.preset_hint, wraplength=330, justify=tk.LEFT,
            bg="#171a1f", fg="#d4d4d8", padx=8, pady=8, font=("Segoe UI", 9),
        )
        self.hint_lbl.pack(fill=tk.X, pady=(0, 8))

        self.scan_entry = tk.Entry(left, bg="#0b0c0e", fg="#f4f4f5", insertbackground="#f4f4f5", relief=tk.FLAT, font=("Consolas", 11))
        self.scan_entry.insert(0, "142.50")
        self.scan_entry.pack(fill=tk.X, ipady=5, pady=(0, 8))
        self.scan_entry.bind("<Return>", lambda _e: self._on_scan_enter())

        btn_row = tk.Frame(left, bg="#121417")
        btn_row.pack(fill=tk.X, pady=(0, 8))
        tk.Button(btn_row, text="First Scan", command=self._on_first_scan, bg="#171a1f", fg="#f4f4f5", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.LEFT, padx=(0, 4))
        tk.Button(btn_row, text="Next Scan", command=self._on_next_scan, bg="#171a1f", fg="#f4f4f5", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.LEFT, padx=4)
        tk.Button(btn_row, text="Took Damage", command=self._on_took_damage, bg="#171a1f", fg="#d4d4d8", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.LEFT, padx=4)
        tk.Button(btn_row, text="Reset", command=self._on_reset_scan, bg="#171a1f", fg="#a1a1aa", relief=tk.FLAT, padx=8, pady=4).pack(side=tk.RIGHT)

        self.results_list = tk.Listbox(left, bg="#0b0c0e", fg="#e4e4e7", selectbackground="#2d81ff", relief=tk.FLAT, font=("Consolas", 10))
        self.results_list.pack(fill=tk.BOTH, expand=True)
        self.results_list.bind("<Double-Button-1>", lambda _e: self._on_add_selected_hit())
        self.results_list.bind("<Return>", lambda _e: self._on_add_selected_hit())

        tk.Button(
            left, text="+ Add Selected to Active Cheats", command=self._on_add_selected_hit,
            bg="#171a1f", fg="#f4f4f5", relief=tk.FLAT, pady=5,
        ).pack(fill=tk.X, pady=(8, 0))

        # 3. Right Panel — Active Cheats
        right = tk.Frame(body, bg="#121417", padx=12, pady=12, highlightthickness=1, highlightbackground="#2a2e37")
        right.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        tk.Label(right, text="Active Cheats", bg="#121417", fg="#f4f4f5", font=("Segoe UI", 11, "bold")).pack(anchor="w")

        self.cheats_container = tk.Frame(right, bg="#121417", pady=8)
        self.cheats_container.pack(fill=tk.BOTH, expand=True)

        footer = tk.Frame(right, bg="#121417")
        footer.pack(fill=tk.X, pady=(8, 0))
        tk.Button(footer, text="Save Cheats", command=lambda: self.ctrl.save_profile_atomic(), bg="#171a1f", fg="#e4e4e7", relief=tk.FLAT, padx=10, pady=4).pack(side=tk.LEFT, padx=(0, 6))
        tk.Button(footer, text="Load Cheats", command=lambda: (self.ctrl.load_profile_atomic(), self._render_cheats()), bg="#171a1f", fg="#e4e4e7", relief=tk.FLAT, padx=10, pady=4).pack(side=tk.LEFT)
        tk.Button(footer, text="Advanced Options", command=self._open_advanced_dialog, bg="#171a1f", fg="#a1a1aa", relief=tk.FLAT, padx=10, pady=4).pack(side=tk.RIGHT)

        # Quiet corner/bottom status line (no popup messageboxes)
        self.status_lbl = tk.Label(self.root, text="Ready", bg="#0b0c0e", fg="#a1a1aa", anchor="e", padx=16, pady=4, font=("Segoe UI", 9))
        self.status_lbl.pack(fill=tk.X)

        self._render_cheats()

    def _bind_shortcuts(self) -> None:
        self.root.bind("<Control-z>", lambda _e: (self.ctrl.undo(), self._render_cheats()))
        self.root.bind("<Control-y>", lambda _e: (self.ctrl.redo(), self._render_cheats()))
        self.root.bind("<Delete>", lambda _e: self._on_delete_selected_cheat())
        # On Windows, user32.GetAsyncKeyState handles F1-F8/F12/END globally (both in-game & focused) without double-firing
        if not isinstance(self.ctrl.backend, WindowsKernel32Backend):
            self.root.bind("<F12>", lambda _e: (self.ctrl.unfreeze_all_panic(), self._render_cheats()))
            self.root.bind("<End>", lambda _e: (self.ctrl.unfreeze_all_panic(), self._render_cheats()))
            for idx in range(1, 9):
                key = f"F{idx}"
                self.root.bind(f"<{key}>", lambda _e, k=key: (self.ctrl.trigger_hotkey(k), self._render_cheats()))

    def _show_status(self, message: str) -> None:
        self.status_lbl.configure(text=message)
        if self._status_after_id:
            self.root.after_cancel(self._status_after_id)
        self._status_after_id = self.root.after(3000, lambda: self.status_lbl.configure(text=""))

    def _on_refresh_proc(self) -> None:
        ok = self.ctrl.refresh_process()
        self.proc_lbl.configure(text=f"● {self.ctrl.process_label}" if ok else f"○ {self.ctrl.process_label}")

    def _on_browse_custom_exe(self) -> None:
        if filedialog is None:
            return
        picked = filedialog.askopenfilename(
            title="Select Mafia II Definitive Edition Executable",
            filetypes=[("Windows Executable", "*.exe"), ("All Files", "*.*")],
        )
        if picked:
            exe_name = os.path.basename(picked)
            ok = self.ctrl.refresh_process(exe_name)
            self.proc_lbl.configure(text=f"● {self.ctrl.process_label}" if ok else f"○ {self.ctrl.process_label}")
            self._show_status(f"Target process set to {exe_name}")

    def _on_toggle_sound(self) -> None:
        enabled = bool(self.sound_var.get())
        self.ctrl.advanced.sound_fx = enabled
        if enabled:
            play_trainer_beep(True, True)
        self._show_status("Cheat audio cues enabled" if enabled else "Cheat audio cues muted")

    def _on_toggle_pin(self) -> None:
        pinned = bool(self.pin_var.get())
        self.ctrl.advanced.pin_on_top = pinned
        self.root.attributes("-topmost", pinned)
        self._show_status("Pinned window on top" if pinned else "Unpinned window")

    def _on_select_preset(self, preset: str) -> None:
        hint = self.ctrl.select_preset(preset)
        self.hint_lbl.configure(text=hint)
        self.results_list.delete(0, tk.END)

    def _populate_hits(self) -> None:
        self.results_list.delete(0, tk.END)
        for hit in self.ctrl.scan_hits[:80]:
            self.results_list.insert(
                tk.END,
                f"0x{hit.address:016X}   {format_display_value(hit.value, hit.data_type)}",
            )

    def _on_scan_enter(self) -> None:
        try:
            self.ctrl.submit_scan_enter(self.scan_entry.get())
            self._populate_hits()
        except ValueError as err:
            self._show_status(str(err))

    def _on_first_scan(self) -> None:
        try:
            self.ctrl.first_scan(self.scan_entry.get())
            self._populate_hits()
        except ValueError as err:
            self._show_status(str(err))

    def _on_next_scan(self) -> None:
        try:
            self.ctrl.next_scan(self.scan_entry.get(), mode="exact")
            self._populate_hits()
        except ValueError as err:
            self._show_status(str(err))

    def _on_took_damage(self) -> None:
        self.ctrl.health_took_damage()
        self._populate_hits()

    def _on_reset_scan(self) -> None:
        self.ctrl.reset_scan()
        self.results_list.delete(0, tk.END)

    def _on_add_selected_hit(self) -> None:
        sel = self.results_list.curselection()
        if not sel:
            self._show_status("Select a result on the left first")
            return
        row = self.ctrl.add_candidate_to_cheats(int(sel[0]))
        self.selected_cheat_id = row.cheat_id
        self._render_cheats()

    def _on_delete_selected_cheat(self) -> None:
        focused = self.root.focus_get()
        if isinstance(focused, tk.Entry):
            return
        if self.selected_cheat_id and self.ctrl.delete_cheat(self.selected_cheat_id):
            self.selected_cheat_id = None
            self._render_cheats()

    def _cheats_signature(self) -> Tuple[Tuple[str, bool, str], ...]:
        return tuple((r.cheat_id, r.frozen, r.hotkey) for r in self.ctrl.cheats)

    def _render_cheats(self) -> None:
        for child in self.cheats_container.winfo_children():
            child.destroy()
        self._live_labels.clear()
        self._rendered_signature = self._cheats_signature()

        if not self.ctrl.cheats:
            tk.Label(
                self.cheats_container,
                text="No active cheats yet. Scan a value on the left and double-click to add it.",
                bg="#121417", fg="#71717a", pady=24,
            ).pack()
            return

        for row in self.ctrl.cheats:
            card = tk.Frame(self.cheats_container, bg="#171a1f", padx=8, pady=6, highlightthickness=1, highlightbackground="#2a2e37")
            card.pack(fill=tk.X, pady=3)
            card.bind("<Button-1>", lambda _e, cid=row.cheat_id: setattr(self, "selected_cheat_id", cid))

            name_ent = tk.Entry(card, width=18, bg="#0b0c0e", fg="#f4f4f5", insertbackground="#f4f4f5", relief=tk.FLAT)
            name_ent.insert(0, row.name)
            name_ent.pack(side=tk.LEFT, padx=(0, 8))
            name_ent.bind("<FocusOut>", lambda _e, cid=row.cheat_id, ent=name_ent: self.ctrl.rename_cheat(cid, ent.get()))
            name_ent.bind("<Return>", lambda _e, cid=row.cheat_id, ent=name_ent: self.ctrl.rename_cheat(cid, ent.get()))

            live_val = self.ctrl.read_typed(row.address, row.data_type)
            live_lbl = tk.Label(
                card, text=format_display_value(live_val, row.data_type),
                width=10, bg="#171a1f", fg="#e4e4e7", font=("Consolas", 10),
            )
            live_lbl.pack(side=tk.LEFT, padx=4)
            self._live_labels[row.cheat_id] = live_lbl

            val_ent = tk.Entry(card, width=9, bg="#0b0c0e", fg="#f4f4f5", insertbackground="#f4f4f5", relief=tk.FLAT, font=("Consolas", 10))
            val_ent.insert(0, row.set_value_text)
            val_ent.pack(side=tk.LEFT, padx=4)
            val_ent.bind("<Return>", lambda _e, cid=row.cheat_id, ent=val_ent: (self.ctrl.set_cheat_value(cid, ent.get()), self._update_live_labels_in_place()))

            tk.Button(
                card, text="Set",
                command=lambda cid=row.cheat_id, ent=val_ent: (self.ctrl.set_cheat_value(cid, ent.get()), self._update_live_labels_in_place()),
                bg="#121417", fg="#e4e4e7", relief=tk.FLAT, padx=6,
            ).pack(side=tk.LEFT, padx=2)

            boost_txt = "+$1k" if row.kind == "money" else ("+30" if row.kind == "ammo" else "+100")
            tk.Button(
                card, text=boost_txt,
                command=lambda cid=row.cheat_id: (self.ctrl.bump_cheat_value(cid), self._render_cheats()),
                bg="#121417", fg="#d4d4d8", relief=tk.FLAT, padx=5,
            ).pack(side=tk.LEFT, padx=2)

            tk.Button(
                card,
                text="Freeze ON" if row.frozen else "Freeze OFF",
                command=lambda cid=row.cheat_id: (self.ctrl.toggle_freeze(cid), self._render_cheats()),
                bg="#2d81ff" if row.frozen else "#121417",
                fg="#ffffff" if row.frozen else "#a1a1aa",
                relief=tk.FLAT, padx=8,
            ).pack(side=tk.LEFT, padx=6)

            hk_btn = tk.Button(
                card,
                text="Bind" if row.hotkey == "None" else row.hotkey,
                bg="#0b0c0e",
                fg="#e4e4e7",
                relief=tk.FLAT,
                width=6,
            )
            hk_btn.configure(command=lambda cid=row.cheat_id, b=hk_btn: self._start_hotkey_capture(cid, b))
            hk_btn.pack(side=tk.LEFT, padx=4)

            tk.Button(
                card, text="✕",
                command=lambda cid=row.cheat_id: (self.ctrl.delete_cheat(cid), self._render_cheats()),
                bg="#171a1f", fg="#a1a1aa", relief=tk.FLAT, padx=6,
            ).pack(side=tk.RIGHT)

    def _start_hotkey_capture(self, cheat_id: str, btn: "tk.Button") -> None:
        """WeMod-style click-to-bind hotkey listener (F1-F8, Num0-Num9, Backspace/Delete clears, Esc cancels)."""
        btn.configure(text="Press…", fg="#fcd34d")

        def _on_key(event: "tk.Event") -> str:  # type: ignore[type-arg]
            ks = str(getattr(event, "keysym", ""))
            self.root.unbind("<KeyPress>", bind_id)
            if ks == "Escape":
                self._render_cheats()
                return "break"
            if ks in ("BackSpace", "Delete"):
                self.ctrl.set_hotkey(cheat_id, "None")
                self._render_cheats()
                return "break"
            mapped: Optional[str] = None
            if ks in ALLOWED_HOTKEYS[1:]:
                mapped = ks
            elif ks.startswith("KP_") and len(ks) == 4 and ks[3].isdigit():
                mapped = f"Num{ks[3]}"
            if mapped:
                self.ctrl.set_hotkey(cheat_id, mapped)
            self._render_cheats()
            return "break"

        bind_id = self.root.bind("<KeyPress>", _on_key)

    def _update_live_labels_in_place(self) -> None:
        for row in self.ctrl.cheats:
            lbl = self._live_labels.get(row.cheat_id)
            if lbl is not None:
                live_val = self.ctrl.read_typed(row.address, row.data_type)
                lbl.configure(text=format_display_value(live_val, row.data_type))

    def _open_advanced_dialog(self) -> None:
        self.ctrl.advanced_open = True
        dlg = tk.Toplevel(self.root)
        dlg.title("Advanced Options")
        dlg.geometry("380x240")
        dlg.configure(bg="#121417", padx=16, pady=14)
        dlg.bind("<Escape>", lambda _e: (self.ctrl.close_advanced_escape(), dlg.destroy()))

        align_var = tk.BooleanVar(value=self.ctrl.advanced.aligned_4byte)
        tk.Checkbutton(
            dlg, text="Fast 4-byte aligned scan", variable=align_var,
            command=lambda: setattr(self.ctrl.advanced, "aligned_4byte", bool(align_var.get())),
            bg="#121417", fg="#e4e4e7", selectcolor="#171a1f",
        ).pack(anchor="w", pady=4)

        tol_frame = tk.Frame(dlg, bg="#121417")
        tol_frame.pack(fill=tk.X, pady=6)
        tk.Label(tol_frame, text="Decimal Tolerance:", bg="#121417", fg="#d4d4d8").pack(side=tk.LEFT)
        tol_ent = tk.Entry(tol_frame, width=8, bg="#0b0c0e", fg="#f4f4f5", relief=tk.FLAT)
        tol_ent.insert(0, str(self.ctrl.advanced.float_tolerance))
        tol_ent.pack(side=tk.RIGHT)
        tol_ent.bind("<FocusOut>", lambda _e: setattr(self.ctrl.advanced, "float_tolerance", max(0.01, float(tol_ent.get() or "0.5"))))

        tk.Button(
            dlg, text="Export Optional scripts/trainer.lua",
            command=lambda: self.ctrl.export_lua_script(),
            bg="#171a1f", fg="#e4e4e7", relief=tk.FLAT, pady=6,
        ).pack(fill=tk.X, pady=(16, 6))

        tk.Button(
            dlg, text="Close (Esc)",
            command=lambda: (self.ctrl.close_advanced_escape(), dlg.destroy()),
            bg="#171a1f", fg="#a1a1aa", relief=tk.FLAT, pady=4,
        ).pack(fill=tk.X)

    def _schedule_live_refresh(self) -> None:
        # Drain thread-safe status notifications from the 50ms freeze/hotkey worker on the main UI thread
        while self._status_queue:
            self._show_status(self._status_queue.popleft())

        # Sync top-bar process status pill without rebuilding focused Entry/Combobox controls
        expected_proc = f"● {self.ctrl.process_label}" if self.ctrl.attached else f"○ {self.ctrl.process_label}"
        if self.proc_lbl.cget("text") != expected_proc:
            self.proc_lbl.configure(text=expected_proc)

        # Rebuild rows ONLY if structural state (row count / freeze state / hotkey) changed externally (e.g. F1/F12 hotkey)
        if self._cheats_signature() != self._rendered_signature:
            self._render_cheats()
        else:
            self._update_live_labels_in_place()

        self.root.after(250, self._schedule_live_refresh)

    def _on_close(self) -> None:
        self.ctrl.clean_shutdown()
        self.root.destroy()

    def run(self) -> None:
        self.root.mainloop()


# ===========================================================================
# Programmatic Self-Test Suite (`python3 mafia2_trainer.py --self-test`)
# ===========================================================================

class TrainerWiringTestSuite(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.practice = PracticeMemoryBackend()
        self.statuses: List[str] = []
        self.ctrl = TrainerController(
            backend=self.practice,
            on_status=self.statuses.append,
            data_dir=self.tmpdir.name,
        )

    def tearDown(self) -> None:
        self.ctrl.clean_shutdown()
        self.tmpdir.cleanup()

    def test_presets_and_enter_key_money_flow(self) -> None:
        hint = self.ctrl.select_preset("money")
        self.assertIn("142.50", hint)
        hits1 = self.ctrl.submit_scan_enter("142.50")
        self.assertGreaterEqual(len(hits1), 2)

        self.practice.simulate_spend_money(250)  # $142.50 -> $140.00
        hits2 = self.ctrl.submit_scan_enter("140.00")
        self.assertEqual(len(hits2), 1)

        row = self.ctrl.add_candidate_to_cheats(0)
        self.assertEqual(row.name, "Wallet Money")
        self.assertTrue(self.ctrl.rename_cheat(row.cheat_id, "Vito Cash"))
        self.assertTrue(self.ctrl.set_cheat_value(row.cheat_id, "9999.99"))
        self.assertEqual(self.ctrl.read_typed(row.address, row.data_type), 999999.0)

    def test_ammo_and_health_flows_plus_hotkeys_and_undo_redo(self) -> None:
        self.ctrl.select_preset("ammo")
        self.ctrl.first_scan("7")
        self.practice.simulate_fire_ammo()
        narrowed = self.ctrl.next_scan("6")
        self.assertEqual(len(narrowed), 1)
        ammo_row = self.ctrl.add_candidate_to_cheats(0)

        self.ctrl.select_preset("health")
        self.ctrl.first_scan("")  # Health range 50..1000
        self.practice.simulate_take_damage(95.0)
        hp_hits = self.ctrl.health_took_damage()
        self.assertEqual(len(hp_hits), 1)
        hp_row = self.ctrl.add_candidate_to_cheats(0)

        self.ctrl.set_hotkey(hp_row.cheat_id, "F1")
        self.ctrl.trigger_hotkey("F1")
        self.assertTrue(hp_row.frozen)

        # F12 Unfreeze All Panic
        self.ctrl.trigger_hotkey("F12")
        self.assertFalse(hp_row.frozen)

        # Delete + Undo/Redo
        self.assertTrue(self.ctrl.delete_cheat(ammo_row.cheat_id))
        self.assertEqual(len(self.ctrl.cheats), 1)
        self.assertTrue(self.ctrl.undo())
        self.assertEqual(len(self.ctrl.cheats), 2)
        self.assertTrue(self.ctrl.redo())
        self.assertEqual(len(self.ctrl.cheats), 1)

    def test_loading_screen_heap_shift_auto_unfreeze_guard(self) -> None:
        self.ctrl.select_preset("health")
        self.ctrl.first_scan("")
        self.practice.simulate_take_damage(95.0)
        self.ctrl.health_took_damage()
        hp_row = self.ctrl.add_candidate_to_cheats(0)
        self.ctrl.toggle_freeze(hp_row.cheat_id)
        self.assertTrue(hp_row.frozen)

        self.practice.simulate_loading_screen_shift()
        tripped = self.ctrl.run_freeze_tick_once()
        self.assertIn(hp_row.cheat_id, tripped)
        self.assertFalse(hp_row.frozen)
        self.assertTrue(hp_row.needs_rescan)

    def test_atomic_save_load_backup_zip_lua_and_escape_drawer(self) -> None:
        self.ctrl.select_preset("money")
        self.ctrl.submit_scan_enter("142.50")
        self.practice.simulate_spend_money(250)
        self.ctrl.submit_scan_enter("140.00")
        row = self.ctrl.add_candidate_to_cheats(0, custom_name="Empire Cash")
        self.ctrl.toggle_freeze(row.cheat_id)

        saved_path = self.ctrl.save_profile_atomic()
        self.assertTrue(os.path.isfile(saved_path))
        # Save a second time to verify .bak rotation
        self.ctrl.rename_cheat(row.cheat_id, "Updated Cash")
        self.ctrl.save_profile_atomic()
        self.assertTrue(os.path.isfile(f"{saved_path}.bak"))

        self.ctrl.cheats.clear()
        self.assertTrue(self.ctrl.load_profile_atomic())
        self.assertEqual(len(self.ctrl.cheats), 1)
        self.assertFalse(self.ctrl.cheats[0].frozen)  # Never auto-freeze stale addresses on load

        zip_path = self.ctrl.backup_saves_zip()
        self.assertTrue(zipfile.is_zipfile(zip_path))

        lua_path = self.ctrl.export_lua_script()
        self.assertTrue(os.path.isfile(lua_path))

        self.assertTrue(self.ctrl.toggle_advanced_drawer())
        self.assertTrue(self.ctrl.close_advanced_escape())
        self.assertFalse(self.ctrl.advanced_open)

    def test_uninstalled_or_closed_game_stays_waiting(self) -> None:
        real_ctrl = TrainerController(data_dir=self.tmpdir.name)
        try:
            # Unless Mafia II Definitive Edition.exe is genuinely running on this host, attached must be False!
            if not any("mafia ii definitive edition.exe" in name.lower() for _, name in real_ctrl.backend.list_processes()):
                self.assertFalse(real_ctrl.attached)
                self.assertEqual(real_ctrl.process_label, "Waiting for Mafia II")
        finally:
            real_ctrl.clean_shutdown()

    def test_rising_edge_hotkeys_launcher_exclusion_and_liveness_autodetach(self) -> None:
        # 1. Launcher.exe must never be mistaken for Mafia II Definitive Edition.exe
        ok, label = self.practice.attach("Launcher.exe")
        self.assertFalse(ok)
        self.assertEqual(label, "Waiting for Mafia II")
        self.ctrl.refresh_process(TARGET_PROCESS_DEFAULT)
        self.assertTrue(self.ctrl.attached)

        # 2. Rising-edge global hotkey polling (holding F1 down across 3 ticks toggles only ONCE)
        self.ctrl.select_preset("ammo")
        self.ctrl.first_scan("7")
        self.practice.simulate_fire_ammo()
        self.ctrl.next_scan("6")
        row = self.ctrl.add_candidate_to_cheats(0)
        self.ctrl.set_hotkey(row.cheat_id, "F1")

        self.practice.simulated_keys_down = {"F1"}
        self.assertEqual(self.ctrl.poll_global_hotkeys_once(), ["F1"])
        self.assertTrue(row.frozen)
        # Key still held down on next 50ms tick -> must NOT toggle back off!
        self.assertEqual(self.ctrl.poll_global_hotkeys_once(), [])
        self.assertTrue(row.frozen)
        # Key released then pressed again -> toggles off cleanly
        self.practice.simulated_keys_down = set()
        self.assertEqual(self.ctrl.poll_global_hotkeys_once(), [])
        self.practice.simulated_keys_down = {"F1"}
        self.assertEqual(self.ctrl.poll_global_hotkeys_once(), ["F1"])
        self.assertFalse(row.frozen)
        self.practice.simulated_keys_down = set()
        self.ctrl.poll_global_hotkeys_once()

        # 3. WeMod-style Numpad hotkey (Num1) + 1-click quick boost (+30 ammo)
        self.assertTrue(self.ctrl.set_hotkey(row.cheat_id, "Num1"))
        self.practice.simulated_keys_down = {"Num1"}
        self.assertEqual(self.ctrl.poll_global_hotkeys_once(), ["Num1"])
        self.assertTrue(row.frozen)
        self.practice.simulated_keys_down = set()
        self.ctrl.poll_global_hotkeys_once()

        before_ammo = self.ctrl.read_typed(row.address, row.data_type) or 0.0
        self.assertTrue(self.ctrl.bump_cheat_value(row.cheat_id))
        after_ammo = self.ctrl.read_typed(row.address, row.data_type) or 0.0
        self.assertEqual(after_ammo, before_ammo + 30.0)

        # 4. Process exit liveness (STILL_ACTIVE / /proc check) auto-unfreezes cheats & detaches
        self.assertTrue(row.frozen)
        self.practice.detach()  # Simulate Mafia II process closing
        self.assertFalse(self.ctrl.poll_lifecycle_once())
        self.assertFalse(self.ctrl.attached)
        self.assertFalse(row.frozen)
        self.assertEqual(self.ctrl.process_label, "Waiting for Mafia II")


def main(argv: List[str]) -> int:
    if "--self-test" in argv:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(TrainerWiringTestSuite)
        result = unittest.TextTestRunner(verbosity=2).run(suite)
        return 0 if result.wasSuccessful() else 1

    use_practice = "--practice" in argv
    ctrl = TrainerController(backend=PracticeMemoryBackend() if use_practice else None)
    if not HAS_TK:
        print("Tkinter is not installed. Run `python3 mafia2_trainer.py --self-test` for headless verification.")
        return 0
    win = SimpleMafia2TrainerWindow(ctrl)
    win.run()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
