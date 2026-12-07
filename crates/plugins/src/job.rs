//! A Windows Job object that ends every plugin when the app ends, even on a crash.
use std::os::windows::io::AsRawHandle;
use windows::Win32::{
    Foundation::HANDLE,
    System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    },
};

/// Never closed: the app's exit closes it, and that ends the plugins.
pub struct Job(HANDLE);

// SAFETY: a job handle is a kernel handle, usable from any thread.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    pub fn new() -> windows::core::Result<Self> {
        // SAFETY: plain Win32 calls with a struct we own for the call's duration.
        unsafe {
            let job = CreateJobObjectW(None, None)?;
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )?;
            Ok(Job(job))
        }
    }

    pub fn add(&self, child: &std::process::Child) {
        // SAFETY: the child's handle is valid while `child` lives.
        let r = unsafe { AssignProcessToJobObject(self.0, HANDLE(child.as_raw_handle())) };
        if let Err(e) = r {
            tracing::warn!("plugin not in the job object: {e}");
        }
    }
}
