use crate::arch_x86_64::{
    idt::register_handler,
    pic::{inb, outb},
};
use crate::drivers::graphics::GraphicsConsole;
use core::{
    arch::asm,
    option::Option::{self, None, Some},
};

static SCANCODE_MAP: [Option<u8>; 128] = {
    let mut map = [None; 128];
    // Letras
    map[0x1E] = Some(b'a');
    map[0x30] = Some(b'b');
    map[0x2E] = Some(b'c');
    map[0x20] = Some(b'd');
    map[0x12] = Some(b'e');
    map[0x21] = Some(b'f');
    map[0x22] = Some(b'g');
    map[0x23] = Some(b'h');
    map[0x17] = Some(b'i');
    map[0x24] = Some(b'j');
    map[0x25] = Some(b'k');
    map[0x26] = Some(b'l');
    map[0x32] = Some(b'm');
    map[0x31] = Some(b'n');
    map[0x18] = Some(b'o');
    map[0x19] = Some(b'p');
    map[0x10] = Some(b'q');
    map[0x13] = Some(b'r');
    map[0x1F] = Some(b's');
    map[0x14] = Some(b't');
    map[0x16] = Some(b'u');
    map[0x2F] = Some(b'v');
    map[0x11] = Some(b'w');
    map[0x2D] = Some(b'x');
    map[0x15] = Some(b'y');
    map[0x2C] = Some(b'z');

    // Números
    map[0x02] = Some(b'1');
    map[0x03] = Some(b'2');
    map[0x04] = Some(b'3');
    map[0x05] = Some(b'4');
    map[0x06] = Some(b'5');
    map[0x07] = Some(b'6');
    map[0x08] = Some(b'7');
    map[0x09] = Some(b'8');
    map[0x0A] = Some(b'9');
    map[0x0B] = Some(b'0');

    // Espacio
    map[0x39] = Some(b' ');

    map
};

static mut INPUT_BUFFER: [u8; 128] = [0; 128];
static mut INPUT_LEN: usize = 0;

// Compartimos la misma instancia de consola (global mutable)
static mut CONSOLE: *mut GraphicsConsole = core::ptr::null_mut();

#[no_mangle]
extern "C" fn keyboard_interrupt_handler() {
    unsafe {
        let sc = inb(0x60);
        if sc & 0x80 != 0 {
            outb(0x20, 0x20);
            asm!("sti");
            return;
        }
        if !CONSOLE.is_null() {
            let console = &mut *CONSOLE;
            match sc {
                0x1C => {
                    console.write_char('\n');
                    process_input(console);
                    INPUT_LEN = 0;
                }
                0x0E => {
                    if INPUT_LEN > 0 {
                        INPUT_LEN -= 1;
                        console.backspace();
                    }
                }
                _ => {
                    if let Some(ch) = SCANCODE_MAP[sc as usize] {
                        if INPUT_LEN < INPUT_BUFFER.len() {
                            INPUT_BUFFER[INPUT_LEN] = ch;
                            INPUT_LEN += 1;
                            console.write_char(ch as char);
                        }
                    }
                }
            }
        }
        outb(0x20, 0x20);
        asm!("sti");
    }
}

unsafe fn process_input(console: &mut GraphicsConsole) {
    let s = core::str::from_utf8_unchecked(&INPUT_BUFFER[..INPUT_LEN]);
    if s == "hola" {
        console.write_line("< Hola dev!");
    } else if s == "clear" { /* opcional: redibujar ventana */
    } else if s.starts_with("echo") {
        console.write_line(&s[5..]);
    } else {
        console.write_line("> Comando no reconocido");
    }
    console.write_string("> ");
}

pub unsafe fn init_keyboard(console: &mut GraphicsConsole) {
    CONSOLE = console as *mut _;
    let handler_addr = keyboard_interrupt_handler as u64;
    register_handler(0x21, handler_addr, 0x08, 0x8E00);
}