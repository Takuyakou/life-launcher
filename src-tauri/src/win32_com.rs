//! The COM apartment guard shared by the Windows shell helpers.

use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};

/// Uninitializes COM on this thread when dropped. Only `init_apartment` makes one.
/// v1.8.0 E1 (H-9): it cannot be moved to another thread (the raw pointer marker makes it neither
/// `Send` nor `Sync`), so the `CoUninitialize` always runs on the thread that initialized COM.
pub(crate) struct ComGuard(std::marker::PhantomData<*const ()>);

impl Drop for ComGuard {
    fn drop(&mut self) {
        // SAFETY: a ComGuard is only made by `init_apartment` after `CoInitializeEx` succeeded on
        // this thread, so this `CoUninitialize` is its pair.
        unsafe { CoUninitialize() };
    }
}

/// Initializes a single-threaded COM apartment on this thread.
pub(crate) fn init_apartment() -> windows::core::Result<ComGuard> {
    // SAFETY: no reserved pointer is passed; the matching `CoUninitialize` runs when the
    // returned guard is dropped.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok()?;
    Ok(ComGuard(std::marker::PhantomData))
}
