//! Cross-platform 64-bit external process memory backend for Mafia II: Definitive Edition (AppID 1030830).
//! Discipline: `0` `.unwrap()` and `0` `.expect()`, explicit 64-bit pointer widths, RAII handle cleanup.

use serde::{Deserialize, Serialize};

pub const TARGET_EXE_DEFAULT: &str = "Mafia II Definitive Edition.exe";
pub const STEAM_APP_ID: u32 = 1030830;
pub const BULK_PAGE_CHUNK_BYTES: usize = 65_536;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryRegion64 {
    pub base_addr: u64,
    pub byte_len: usize,
    pub is_module_image: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CheatKind {
    HealthFloat,
    MoneyCents,
    AmmoInt32,
    Generic,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ValueKind {
    Int32,
    Float32,
    DualMoneyCents,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackendAttachReport {
    pub attached: bool,
    pub pid: u32,
    pub platform_tier: String,
    pub diagnostic: String,
}

pub trait MemoryBackend: Send {
    fn attach_process(&mut self, exe_filter: &str) -> Result<BackendAttachReport, String>;
    fn is_alive(&self) -> bool;
    fn enumerate_rw_regions(&self) -> Result<Vec<MemoryRegion64>, String>;
    fn read_bytes(&self, address: u64, buf: &mut [u8]) -> Result<usize, String>;
    fn write_bytes(&self, address: u64, data: &[u8]) -> Result<usize, String>;
    fn detach_clean(&mut self);
}

/// Pure Anti-Crash Heap Reallocation Guard:
/// Verifies live target bytes before every 50ms freeze write so chapter loads never corrupt reallocated heap structs.
pub fn evaluate_freeze_safety_bounds(kind: CheatKind, raw_four_bytes: [u8; 4]) -> Result<(), String> {
    match kind {
        CheatKind::HealthFloat => {
            let v = f32::from_le_bytes(raw_four_bytes);
            if !v.is_finite() || !(0.0..=100_000.0).contains(&v) {
                return Err(String::from(
                    "Chapter/Reload Detected — Re-scan Required (Health Bounds Shifted)",
                ));
            }
        }
        CheatKind::MoneyCents => {
            let cents = i32::from_le_bytes(raw_four_bytes);
            if !(-1_000_000..=2_000_000_000).contains(&cents) {
                return Err(String::from(
                    "Chapter/Reload Detected — Re-scan Required (Wallet Pointer Shifted)",
                ));
            }
        }
        CheatKind::AmmoInt32 => {
            let ammo = i32::from_le_bytes(raw_four_bytes);
            if !(0..=99_999).contains(&ammo) {
                return Err(String::from(
                    "Chapter/Reload Detected — Re-scan Required (Ammo Pointer Shifted)",
                ));
            }
        }
        CheatKind::Generic => {}
    }
    Ok(())
}

/// Pure Dual Money Encoder (`$142.50` -> `14250` `i32` cents and `142.50_f32`).
pub fn encode_dual_money(dollars: f64) -> Result<(i32, f32), String> {
    if !dollars.is_finite() || !(0.0..=20_000_000.0).contains(&dollars) {
        return Err(String::from("Dollar value out of bounds ($0..$20,000,000)"));
    }
    let cents_f = (dollars * 100.0).round();
    if cents_f < f64::from(i32::MIN) || cents_f > f64::from(i32::MAX) {
        return Err(String::from("Cents overflowed signed 32-bit integer"));
    }
    #[allow(clippy::cast_possible_truncation)]
    let cents = cents_f as i32;
    #[allow(clippy::cast_possible_truncation)]
    let as_float = dollars as f32;
    Ok((cents, as_float))
}

/// 4-byte aligned contiguous `Vec<u64>` RAM scanner (`step_by(4)`).
#[derive(Default)]
pub struct AlignedRamScanner {
    pub candidates: Vec<(u64, [u8; 4])>,
    pub module_hits: usize,
}

impl AlignedRamScanner {
    pub fn new() -> Self {
        Self {
            candidates: Vec::new(),
            module_hits: 0,
        }
    }

    pub fn reset(&mut self) {
        self.candidates.clear();
        self.module_hits = 0;
    }

    pub fn first_scan_range(
        &mut self,
        backend: &dyn MemoryBackend,
        kind: ValueKind,
        min_val: f64,
        max_val: f64,
    ) -> Result<usize, String> {
        let regions = backend.enumerate_rw_regions()?;
        let mut found: Vec<(u64, [u8; 4])> = Vec::new();
        let mut chunk = vec![0_u8; BULK_PAGE_CHUNK_BYTES];

        let low = min_val.min(max_val);
        let high = min_val.max(max_val);

        let mut mod_hits: usize = 0;
        for region in regions {
            let mut offset: usize = 0;
            while offset + 4 <= region.byte_len {
                let to_read = (region.byte_len - offset).min(BULK_PAGE_CHUNK_BYTES);
                let Some(slice) = chunk.get_mut(..to_read) else {
                    break;
                };
                let addr = region.base_addr.saturating_add(offset as u64);
                if let Ok(bytes_read) = backend.read_bytes(addr, slice) {
                    let mut idx: usize = 0;
                    while idx + 4 <= bytes_read {
                        if let Some(window) = slice.get(idx..idx + 4) {
                            let raw = [window[0], window[1], window[2], window[3]];
                            let matched = match kind {
                                ValueKind::Float32 => {
                                    let fv = f64::from(f32::from_le_bytes(raw));
                                    fv.is_finite() && fv >= low && fv <= high
                                }
                                ValueKind::Int32 | ValueKind::DualMoneyCents => {
                                    let iv = f64::from(i32::from_le_bytes(raw));
                                    iv >= low && iv <= high
                                }
                            };
                            if matched {
                                if region.is_module_image {
                                    mod_hits = mod_hits.saturating_add(1);
                                }
                                found.push((addr.saturating_add(idx as u64), raw));
                            }
                        }
                        idx += 4;
                    }
                }
                offset = offset.saturating_add(to_read);
            }
        }

        self.module_hits = mod_hits;
        self.candidates = found;
        Ok(self.candidates.len())
    }
}

// ===========================================================================
// 1. Windows x64 Native Backend (`windows-sys`)
// ===========================================================================
#[cfg(target_os = "windows")]
pub struct PlatformMemoryBackend {
    handle: windows_sys::Win32::Foundation::HANDLE,
    pid: u32,
}

#[cfg(target_os = "windows")]
unsafe impl Send for PlatformMemoryBackend {}

#[cfg(target_os = "windows")]
impl Default for PlatformMemoryBackend {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "windows")]
impl PlatformMemoryBackend {
    pub fn new() -> Self {
        Self {
            handle: core::ptr::null_mut(),
            pid: 0,
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for PlatformMemoryBackend {
    fn drop(&mut self) {
        self.detach_clean();
    }
}

#[cfg(target_os = "windows")]
impl MemoryBackend for PlatformMemoryBackend {
    fn attach_process(&mut self, exe_filter: &str) -> Result<BackendAttachReport, String> {
        use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        };
        use windows_sys::Win32::System::Threading::{
            OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_OPERATION, PROCESS_VM_READ,
            PROCESS_VM_WRITE,
        };

        self.detach_clean();
        let needle = exe_filter.to_ascii_lowercase();

        // SAFETY: Kernel32 snapshot enumeration over local process table; handle closed unconditionally.
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap == INVALID_HANDLE_VALUE || snap.is_null() {
            return Err(String::from("CreateToolhelp32Snapshot failed"));
        }

        let mut entry: PROCESSENTRY32W = unsafe { core::mem::zeroed() };
        entry.dwSize = core::mem::size_of::<PROCESSENTRY32W>() as u32;

        let mut matched_pid: Option<u32> = None;
        let first_ok = unsafe { Process32FirstW(snap, &mut entry) };
        if first_ok != 0 {
            loop {
                let nul_pos = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name_slice = entry.szExeFile.get(..nul_pos).unwrap_or(&[]);
                let exe_name = String::from_utf16_lossy(name_slice);
                let lower = exe_name.to_ascii_lowercase();
                if !lower.contains("launcher.exe") && lower.contains(&needle) {
                    matched_pid = Some(entry.th32ProcessID);
                    break;
                }
                if unsafe { Process32NextW(snap, &mut entry) } == 0 {
                    break;
                }
            }
        }
        unsafe {
            CloseHandle(snap);
        }

        let Some(pid) = matched_pid else {
            return Ok(BackendAttachReport {
                attached: false,
                pid: 0,
                platform_tier: String::from("windows-x64"),
                diagnostic: format!(
                    "Process '{}' (Steam AppID {}) not currently running.",
                    exe_filter, STEAM_APP_ID
                ),
            });
        };

        let access = PROCESS_VM_READ
            | PROCESS_VM_WRITE
            | PROCESS_VM_OPERATION
            | PROCESS_QUERY_INFORMATION;
        let proc_handle = unsafe { OpenProcess(access, 0, pid) };
        if proc_handle.is_null() {
            return Err(String::from(
                "OpenProcess denied — run Launch_Trainer_Windows.bat as Administrator (UAC).",
            ));
        }

        self.handle = proc_handle;
        self.pid = pid;
        Ok(BackendAttachReport {
            attached: true,
            pid: self.pid,
            platform_tier: String::from("windows-x64"),
            diagnostic: format!("Attached x64 PID {}", self.pid),
        })
    }

    fn is_alive(&self) -> bool {
        use windows_sys::Win32::System::Threading::GetExitCodeProcess;
        const WIN32_STILL_ACTIVE: u32 = 259;
        if self.handle.is_null() || self.pid == 0 {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = unsafe { GetExitCodeProcess(self.handle, &mut exit_code) };
        ok != 0 && exit_code == WIN32_STILL_ACTIVE
    }

    fn enumerate_rw_regions(&self) -> Result<Vec<MemoryRegion64>, String> {
        use windows_sys::Win32::System::Memory::{
            VirtualQueryEx, MEMORY_BASIC_INFORMATION, MEM_COMMIT, MEM_IMAGE, MEM_PRIVATE,
            PAGE_EXECUTE_READWRITE, PAGE_EXECUTE_WRITECOPY, PAGE_GUARD, PAGE_NOACCESS,
            PAGE_READWRITE, PAGE_WRITECOPY,
        };

        if self.handle.is_null() {
            return Err(String::from("Not attached to Mafia II DE process"));
        }

        let writable_mask =
            PAGE_READWRITE | PAGE_WRITECOPY | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY;
        let mut regions = Vec::new();
        let mut cursor: usize = 0;
        let max_user_addr: usize = 0x0000_7FFF_FFFE_FFFF;

        while cursor < max_user_addr {
            let mut mbi: MEMORY_BASIC_INFORMATION = unsafe { core::mem::zeroed() };
            let queried = unsafe {
                VirtualQueryEx(
                    self.handle,
                    cursor as *const core::ffi::c_void,
                    &mut mbi,
                    core::mem::size_of::<MEMORY_BASIC_INFORMATION>(),
                )
            };
            if queried == 0 || mbi.RegionSize == 0 {
                break;
            }
            let is_committed = mbi.State == MEM_COMMIT;
            let is_guarded = (mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) != 0;
            let is_rw = (mbi.Protect & writable_mask) != 0;
            let is_scannable_type = mbi.Type == MEM_PRIVATE || mbi.Type == MEM_IMAGE;

            if is_committed && !is_guarded && is_rw && is_scannable_type {
                regions.push(MemoryRegion64 {
                    base_addr: mbi.BaseAddress as u64,
                    byte_len: mbi.RegionSize,
                    is_module_image: mbi.Type == MEM_IMAGE,
                });
            }
            let Some(next) = (mbi.BaseAddress as usize).checked_add(mbi.RegionSize) else {
                break;
            };
            if next <= cursor {
                break;
            }
            cursor = next;
        }
        Ok(regions)
    }

    fn read_bytes(&self, address: u64, buf: &mut [u8]) -> Result<usize, String> {
        use windows_sys::Win32::System::Diagnostics::Debug::ReadProcessMemory;
        if self.handle.is_null() {
            return Err(String::from("Process handle closed"));
        }
        let mut read_count: usize = 0;
        let ok = unsafe {
            ReadProcessMemory(
                self.handle,
                address as usize as *const core::ffi::c_void,
                buf.as_mut_ptr().cast(),
                buf.len(),
                &mut read_count,
            )
        };
        if ok == 0 || read_count == 0 {
            return Err(String::from("ReadProcessMemory failed on page"));
        }
        Ok(read_count)
    }

    fn write_bytes(&self, address: u64, data: &[u8]) -> Result<usize, String> {
        use windows_sys::Win32::System::Diagnostics::Debug::WriteProcessMemory;
        if self.handle.is_null() {
            return Err(String::from("Process handle closed"));
        }
        let mut written: usize = 0;
        let ok = unsafe {
            WriteProcessMemory(
                self.handle,
                address as usize as *const core::ffi::c_void,
                data.as_ptr().cast(),
                data.len(),
                &mut written,
            )
        };
        if ok == 0 || written != data.len() {
            return Err(String::from("WriteProcessMemory failed"));
        }
        Ok(written)
    }

    fn detach_clean(&mut self) {
        if !self.handle.is_null() {
            unsafe {
                windows_sys::Win32::Foundation::CloseHandle(self.handle);
            }
            self.handle = core::ptr::null_mut();
            self.pid = 0;
        }
    }
}

// ===========================================================================
// 2. Linux / Steam Deck Proton Backend (`/proc/<pid>/maps` + `process_vm_readv`)
// ===========================================================================
#[cfg(target_os = "linux")]
pub struct PlatformMemoryBackend {
    pid: i32,
}

#[cfg(target_os = "linux")]
impl Default for PlatformMemoryBackend {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "linux")]
impl PlatformMemoryBackend {
    pub fn new() -> Self {
        Self { pid: 0 }
    }

    fn check_yama_ptrace_scope() -> String {
        match std::fs::read_to_string("/proc/sys/kernel/yama/ptrace_scope") {
            Ok(raw) => {
                let trimmed = raw.trim();
                if trimmed == "0" || trimmed == "1" {
                    format!("yama.ptrace_scope={} (Proton VM ready)", trimmed)
                } else {
                    format!(
                        "yama.ptrace_scope={} — run `echo 0 | sudo tee /proc/sys/kernel/yama/ptrace_scope` or grant CAP_SYS_PTRACE",
                        trimmed
                    )
                }
            }
            Err(_) => String::from("ptrace_scope unavailable"),
        }
    }
}

#[cfg(target_os = "linux")]
impl Drop for PlatformMemoryBackend {
    fn drop(&mut self) {
        self.detach_clean();
    }
}

#[cfg(target_os = "linux")]
impl MemoryBackend for PlatformMemoryBackend {
    fn attach_process(&mut self, exe_filter: &str) -> Result<BackendAttachReport, String> {
        self.detach_clean();
        let needle = exe_filter.to_ascii_lowercase();
        let proc_entries = std::fs::read_dir("/proc").map_err(|e| e.to_string())?;

        for entry_res in proc_entries {
            let Ok(entry) = entry_res else {
                continue;
            };
            let file_name = entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            let Ok(parsed_pid) = pid_str.parse::<i32>() else {
                continue;
            };
            let cmdline_path = format!("/proc/{}/cmdline", parsed_pid);
            let Ok(cmd_bytes) = std::fs::read(cmdline_path) else {
                continue;
            };
            let cmd_str = String::from_utf8_lossy(&cmd_bytes).to_ascii_lowercase();
            if !cmd_str.contains("launcher.exe")
                && (cmd_str.contains(&needle)
                    || cmd_str.contains("mafia ii definitive edition.exe"))
            {
                self.pid = parsed_pid;
                return Ok(BackendAttachReport {
                    attached: true,
                    pid: parsed_pid.max(0) as u32,
                    platform_tier: String::from("linux-proton"),
                    diagnostic: format!(
                        "Attached Proton/Wine PID {} ({})",
                        parsed_pid,
                        Self::check_yama_ptrace_scope()
                    ),
                });
            }
        }

        Ok(BackendAttachReport {
            attached: false,
            pid: 0,
            platform_tier: String::from("linux-proton"),
            diagnostic: format!(
                "Proton target '{}' (AppID {}) not running. {}",
                exe_filter,
                STEAM_APP_ID,
                Self::check_yama_ptrace_scope()
            ),
        })
    }

    fn is_alive(&self) -> bool {
        if self.pid <= 0 {
            return false;
        }
        unsafe { libc::kill(self.pid, 0) == 0 }
    }

    fn enumerate_rw_regions(&self) -> Result<Vec<MemoryRegion64>, String> {
        if self.pid <= 0 {
            return Err(String::from("Not attached to Proton PID"));
        }
        let maps_text =
            std::fs::read_to_string(format!("/proc/{}/maps", self.pid)).map_err(|e| e.to_string())?;
        let mut regions = Vec::new();

        for line in maps_text.lines() {
            let mut cols = line.split_whitespace();
            let Some(range_col) = cols.next() else {
                continue;
            };
            let Some(perms_col) = cols.next() else {
                continue;
            };
            if !perms_col.starts_with("rw-p") {
                continue;
            }
            let mut bounds = range_col.split('-');
            let (Some(start_hex), Some(end_hex)) = (bounds.next(), bounds.next()) else {
                continue;
            };
            let (Ok(start), Ok(end)) = (
                u64::from_str_radix(start_hex, 16),
                u64::from_str_radix(end_hex, 16),
            ) else {
                continue;
            };
            if end > start {
                let is_mod = line.to_ascii_lowercase().contains(".exe");
                #[allow(clippy::cast_possible_truncation)]
                let byte_len = (end - start) as usize;
                regions.push(MemoryRegion64 {
                    base_addr: start,
                    byte_len,
                    is_module_image: is_mod,
                });
            }
        }
        Ok(regions)
    }

    fn read_bytes(&self, address: u64, buf: &mut [u8]) -> Result<usize, String> {
        if self.pid <= 0 {
            return Err(String::from("Proton PID not attached"));
        }
        let local_iov = libc::iovec {
            iov_base: buf.as_mut_ptr().cast(),
            iov_len: buf.len(),
        };
        let remote_iov = libc::iovec {
            iov_base: address as usize as *mut libc::c_void,
            iov_len: buf.len(),
        };
        // SAFETY: `process_vm_readv` copies directly from target `self.pid` VM into valid `buf` slice.
        let transferred =
            unsafe { libc::process_vm_readv(self.pid, &local_iov, 1, &remote_iov, 1, 0) };
        if transferred <= 0 {
            return Err(String::from("process_vm_readv failed — verify yama.ptrace_scope"));
        }
        #[allow(clippy::cast_sign_loss)]
        Ok(transferred as usize)
    }

    fn write_bytes(&self, address: u64, data: &[u8]) -> Result<usize, String> {
        if self.pid <= 0 {
            return Err(String::from("Proton PID not attached"));
        }
        let local_iov = libc::iovec {
            iov_base: data.as_ptr() as *mut libc::c_void,
            iov_len: data.len(),
        };
        let remote_iov = libc::iovec {
            iov_base: address as usize as *mut libc::c_void,
            iov_len: data.len(),
        };
        // SAFETY: `process_vm_writev` copies `data` slice into target `self.pid` writable page.
        let transferred =
            unsafe { libc::process_vm_writev(self.pid, &local_iov, 1, &remote_iov, 1, 0) };
        if transferred <= 0 {
            return Err(String::from("process_vm_writev failed"));
        }
        #[allow(clippy::cast_sign_loss)]
        Ok(transferred as usize)
    }

    fn detach_clean(&mut self) {
        self.pid = 0;
    }
}

// ===========================================================================
// 3. macOS CrossOver / Whisky Wine Backend (Honest SIP & Mode A Lua Guidance)
// ===========================================================================
#[cfg(target_os = "macos")]
pub struct PlatformMemoryBackend {
    attached_bottle: Option<String>,
}

#[cfg(target_os = "macos")]
impl Default for PlatformMemoryBackend {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "macos")]
impl PlatformMemoryBackend {
    pub fn new() -> Self {
        Self {
            attached_bottle: None,
        }
    }
}

#[cfg(target_os = "macos")]
impl MemoryBackend for PlatformMemoryBackend {
    fn attach_process(&mut self, exe_filter: &str) -> Result<BackendAttachReport, String> {
        self.attached_bottle = Some(format!("CrossOver/Whisky ({})", exe_filter));
        Ok(BackendAttachReport {
            attached: false,
            pid: 0,
            platform_tier: String::from("macos-wine"),
            diagnostic: format!(
                "macOS SIP blocks unsigned task_for_pid / mach_vm_write for AppID {} without debugger entitlement. Use Mode A (Stage pc/scripts/trainer.lua into your CrossOver/Whisky bottle).",
                STEAM_APP_ID
            ),
        })
    }

    fn is_alive(&self) -> bool {
        self.attached_bottle.as_deref().is_some_and(|b| b.is_empty())
    }

    fn enumerate_rw_regions(&self) -> Result<Vec<MemoryRegion64>, String> {
        Err(String::from(
            "macOS mach_vm_region requires debugger code-signing entitlement; use Mode A Lua ScriptHook staging.",
        ))
    }

    fn read_bytes(&self, _address: u64, _buf: &mut [u8]) -> Result<usize, String> {
        Err(String::from("macOS mach_vm_read blocked by SIP on unsigned portable binaries"))
    }

    fn write_bytes(&self, _address: u64, _data: &[u8]) -> Result<usize, String> {
        Err(String::from("macOS mach_vm_write blocked by SIP on unsigned portable binaries"))
    }

    fn detach_clean(&mut self) {
        self.attached_bottle = None;
    }
}
