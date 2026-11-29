//! Spike 4: mlua Luau sandbox. Run with `cargo test`.

#[cfg(test)]
mod tests {
    use mlua::{Lua, VmState};
    use std::sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    };

    fn sandboxed() -> Lua {
        let lua = Lua::new();
        let add_one = lua.create_function(|_, n: i64| Ok(n + 1)).unwrap();
        lua.globals().set("add_one", add_one).unwrap();
        lua.sandbox(true).unwrap();
        lua
    }

    #[test]
    fn rust_function_is_callable_from_luau() {
        let lua = sandboxed();
        assert_eq!(lua.load("return add_one(41)").eval::<i64>().unwrap(), 42);
    }

    #[test]
    fn os_execute_fails() {
        let lua = sandboxed();
        let err = lua.load("os.execute('calc.exe')").exec().unwrap_err();
        println!("os.execute -> {err}");
    }

    #[test]
    fn io_loadstring_and_require_are_absent_or_fail() {
        let lua = sandboxed();
        let present: (bool, bool) = lua
            .load("return io ~= nil, loadstring ~= nil")
            .eval()
            .unwrap();
        println!(
            "io present: {}, loadstring present: {}",
            present.0, present.1
        );
        assert!(!present.0, "io must not exist");
        let req = lua.load("require('x')").exec();
        println!("require -> {req:?}");
        assert!(req.is_err());
    }

    #[test]
    fn globals_and_libraries_are_read_only() {
        let lua = sandboxed();
        assert!(lua.load("string.len = nil").exec().is_err());
    }

    #[test]
    fn interrupt_stops_an_endless_loop() {
        // PLAN.md §5 wants an instruction budget; Luau interrupts make that possible.
        let lua = sandboxed();
        let ticks = Arc::new(AtomicU32::new(0));
        let t = ticks.clone();
        lua.set_interrupt(move |_| {
            if t.fetch_add(1, Ordering::Relaxed) > 10_000 {
                return Err(mlua::Error::runtime("instruction budget exceeded"));
            }
            Ok(VmState::Continue)
        });
        let err = lua.load("while true do end").exec().unwrap_err();
        assert!(err.to_string().contains("budget"), "{err}");
    }
}
