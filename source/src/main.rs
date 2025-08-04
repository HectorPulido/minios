#![no_std]
#![no_main]

#[warn(unused_imports)]
use core::panic::PanicInfo;

#[cfg(not(test))]
#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

mod arch_x86_64;
mod drivers;

use arch_x86_64::{
    idt::init_idt,
    pic::{enable_keyboard_irq, remap_pic},
};
use drivers::graphics::GraphicsConsole;
use drivers::keyboard::init_keyboard;

#[no_mangle]
pub extern "C" fn _start() -> ! {
    unsafe {
        // 1) Inicializamos consola en ventana: x=50,y=50,w=540,h=380, título
        let mut console = GraphicsConsole::new_window(50, 50, 540, 380, "Mini Rust OS");

        // 2) Setup de interrupciones y teclado
        remap_pic();
        init_idt();
        init_keyboard(&mut console);

        enable_keyboard_irq();
        core::arch::asm!("sti");

        // 3) Mensajes iniciales dentro de la ventana
        console.write_line("Sistema minimal Rust OS");
        console.write_line("Escribe algo y presiona Enter...");
        console.write_string("> ");

        // 4) Bucle principal
        loop {
            core::arch::asm!("hlt");
        }
    }
}
