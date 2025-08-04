// File: ./main.rs
#![no_std]
#![no_main]

mod arch_x86_64;
mod drivers;

use core::panic::PanicInfo;
#[cfg(not(test))]
#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}

// Importamos desde nuestros módulos
use arch_x86_64::{
    idt::init_idt,
    pic::{enable_keyboard_irq, remap_pic},
};
use drivers::{
    keyboard::init_keyboard,
    vga::{write_line, write_string},
};

#[no_mangle]
pub extern "C" fn _start() -> ! {
    unsafe {
        // 1) Remapeamos el PIC
        remap_pic();

        // 2) Inicializamos la IDT
        init_idt();

        // 3) Inicializamos el teclado (registra su ISR)
        init_keyboard();

        // 4) Habilitamos IRQ1 (teclado)
        enable_keyboard_irq();

        // 5) Activamos interrupciones
        core::arch::asm!("sti");
    }

    unsafe {
        const VGA_COLOR: u8 = 0x0F; // Color blanco
        write_line("Sistema minimal Rust OS", VGA_COLOR);
        write_line("Escribe algo y presiona Enter...", VGA_COLOR);
        write_string("> ", VGA_COLOR);
    }

    loop {
        unsafe {
            core::arch::asm!("hlt");
        }
    }
}


// File: ./drivers/mod.rs
pub mod keyboard;
pub mod vga;

// File: ./drivers/keyboard.rs
use core::arch::asm;

use crate::arch_x86_64::{
    idt::register_handler,
    pic::{inb, outb},
};
use crate::drivers::vga::{backspace_on_vga, write_byte, write_line, write_string, VGA_COLOR};

/// Mapa de scancodes -> ASCII (simplificado)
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

#[no_mangle]
extern "C" fn keyboard_interrupt_handler() {
    unsafe {
        let scancode = inb(0x60);

        // Si el bit más alto está en 1, es "key release"
        if scancode & 0x80 != 0 {
            // Ignoramos liberaciones en este ejemplo
            outb(0x20, 0x20); // EOI
            asm!("sti");
            return;
        }

        // Enter (scancode 0x1C)
        if scancode == 0x1C {
            write_byte(b'\n', VGA_COLOR);
            process_input();
            INPUT_LEN = 0;
        }
        // Backspace (scancode 0x0E)
        else if scancode == 0x0E {
            if INPUT_LEN > 0 {
                INPUT_LEN -= 1;
                backspace_on_vga();
            }
        }
        // Tecla normal
        else {
            if let Some(ch) = SCANCODE_MAP[scancode as usize] {
                if INPUT_LEN < INPUT_BUFFER.len() {
                    INPUT_BUFFER[INPUT_LEN] = ch;
                    INPUT_LEN += 1;
                    write_byte(ch, VGA_COLOR);
                }
            }
        }

        // EOI
        outb(0x20, 0x20);
        core::arch::asm!("sti");
    }
}

/// Procesa el contenido de INPUT_BUFFER cuando presionamos Enter
unsafe fn process_input() {
    // Convirtiendo a &str (asumiendo ASCII simple)
    let input_str = core::str::from_utf8_unchecked(&INPUT_BUFFER[..INPUT_LEN]);

    if input_str == "hola" {
        write_line("> Hola dev!", VGA_COLOR);
    } else if input_str == "clear" {
        crate::drivers::vga::clear_screen();
    } else if input_str.starts_with("echo") {
        let echo_str = &input_str[5..];
        write_line(echo_str, VGA_COLOR);
    } else {
        write_line("> Comando no reconocido", VGA_COLOR);
    }

    write_string("> ", VGA_COLOR);
}

/// Inicializa el teclado: registra el handler en la IDT
pub unsafe fn init_keyboard() {
    let handler_fn = keyboard_interrupt_handler as u64;
    // Vector 0x21 (33 decimal) es IRQ1 del teclado.
    register_handler(0x21, handler_fn as u64, 0x08, 0x8E00);
}


// File: ./drivers/vga.rs
// Dirección base de memoria de texto VGA
pub const VGA_BUFFER: *mut u8 = 0xb8000 as *mut u8;
// Color por defecto (blanco sobre negro, por ejemplo)
pub const VGA_COLOR: u8 = 0x0F;

static mut CURRENT_COL: usize = 0;
static mut CURRENT_ROW: usize = 0;

/// Limpia la pantalla
pub unsafe fn clear_screen() {
    for i in 0..(80 * 25) {
        *VGA_BUFFER.offset(i as isize * 2) = b' ';
        *VGA_BUFFER.offset(i as isize * 2 + 1) = VGA_COLOR;
    }
    CURRENT_COL = 0;
    CURRENT_ROW = 0;
}

/// Escribe un solo byte en la posición actual (con color por defecto).
pub unsafe fn write_byte(byte: u8, color: u8) {
    if byte == b'\n' {
        CURRENT_COL = 0;
        CURRENT_ROW += 1;
        return;
    }

    let offset = (CURRENT_ROW * 80 + CURRENT_COL) as isize;
    *VGA_BUFFER.offset(offset * 2) = byte;
    *VGA_BUFFER.offset(offset * 2 + 1) = color;

    CURRENT_COL += 1;
    if CURRENT_COL >= 80 {
        CURRENT_COL = 0;
        CURRENT_ROW += 1;
    }
}

/// Escribe una cadena
pub unsafe fn write_string(s: &str, color: u8) {
    for &byte in s.as_bytes() {
        match byte {
            // ASCII printable o newline
            0x20..=0x7e | b'\n' => write_byte(byte, color),
            // Otra cosa -> mostramos 0xfe
            _ => write_byte(0xfe, color),
        }
    }
}

/// Escribe una cadena y luego un salto de línea
pub unsafe fn write_line(s: &str, color: u8) {
    write_string(s, color);
    write_byte(b'\n', color);
}

/// Mueve el cursor hacia atrás una posición y borra el carácter
pub unsafe fn backspace_on_vga() {
    if CURRENT_COL > 0 {
        CURRENT_COL -= 1;
    } else {
        if CURRENT_ROW > 0 {
            CURRENT_ROW -= 1;
            CURRENT_COL = 79; // final de la línea anterior
        }
    }
    let offset = (CURRENT_ROW * 80 + CURRENT_COL) as isize;
    *VGA_BUFFER.offset(offset * 2) = b' ';
    *VGA_BUFFER.offset(offset * 2 + 1) = VGA_COLOR;
}


// File: ./arch_x86_64/idt.rs
use core::arch::asm;

#[repr(C, packed)]
#[derive(Clone, Copy)]
struct IdtEntry {
    offset_low: u16,
    selector: u16,
    options: u16,
    offset_mid: u16,
    offset_high: u32,
    reserved: u32,
}

impl IdtEntry {
    const fn missing() -> Self {
        Self {
            offset_low: 0,
            selector: 0,
            options: 0,
            offset_mid: 0,
            offset_high: 0,
            reserved: 0,
        }
    }

    fn set_handler(&mut self, handler: u64, selector: u16, options: u16) {
        self.offset_low = (handler & 0xFFFF) as u16;
        self.offset_mid = ((handler >> 16) & 0xFFFF) as u16;
        self.offset_high = ((handler >> 32) & 0xFFFFFFFF) as u32;
        self.selector = selector;
        self.options = options;
        self.reserved = 0;
    }
}

// 256 entradas en la IDT
static mut IDT: [IdtEntry; 256] = [IdtEntry::missing(); 256];

#[repr(C, packed)]
struct IdtDescriptor {
    limit: u16,
    base: u64,
}

// Carga la IDT usando lidt
pub unsafe fn load_idt() {
    let descriptor = IdtDescriptor {
        limit: (core::mem::size_of::<[IdtEntry; 256]>() - 1) as u16,
        base: IDT.as_ptr() as u64,
    };
    asm!(
        "lidt [{desc}]",
        desc = in(reg) &descriptor
    );
}

/// Función pública para inicializar la IDT entera (dejándola vacía inicialmente).
pub unsafe fn init_idt() {
    // Dejar en missing() todas las entradas
    for i in 0..256 {
        IDT[i] = IdtEntry::missing();
    }

    // Cargar la IDT en el registro correspondiente
    load_idt();
}

/// Registra una rutina de interrupción en el vector dado (por ejemplo, 0x21 para el teclado).
pub unsafe fn register_handler(vector: u8, handler_fn: u64, selector: u16, options: u16) {
    IDT[vector as usize].set_handler(handler_fn, selector, options);
}


// File: ./arch_x86_64/mod.rs
pub mod idt;
pub mod pic;
// Podrías agregar más cosas, como interrupts.rs, gdt.rs, etc.


// File: ./arch_x86_64/pic.rs
use core::arch::asm;

/// Escribe un byte (val) en un puerto (port)
pub unsafe fn outb(port: u16, val: u8) {
    asm!(
        "out dx, al",
        in("dx") port,
        in("al") val,
    );
}

/// Lee un byte desde un puerto (port)
pub unsafe fn inb(port: u16) -> u8 {
    let val: u8;
    asm!(
        "in al, dx",
        in("dx") port,
        out("al") val,
    );
    val
}

/// Remapea el PIC maestro/esclavo para que las IRQ no colisionen con excepciones de la CPU.
pub unsafe fn remap_pic() {
    // ICW1
    outb(0x20, 0x11);
    outb(0xA0, 0x11);
    // ICW2
    outb(0x21, 0x20);
    outb(0xA1, 0x28);
    // ICW3
    outb(0x21, 0x04);
    outb(0xA1, 0x02);
    // ICW4
    outb(0x21, 0x01);
    outb(0xA1, 0x01);

    // Máscaras: 0 => habilitado
    outb(0x21, 0x00);
    outb(0xA1, 0x00);
}

/// Habilita la IRQ dada (por ejemplo, enable_irq(1) para teclado).
/// Si IRQ=1 => deshabilita el bit 1 (poniéndolo en 0) en la máscara del PIC maestro.
pub unsafe fn enable_irq(irq: u8) {
    // Leemos la máscara actual del PIC maestro
    let mut mask = inb(0x21);
    // Ponemos en 0 el bit correspondiente a la IRQ
    mask &= !(1 << irq);
    outb(0x21, mask);
}

pub unsafe fn enable_keyboard_irq() {
    outb(0x21, 0xFD);
}

/// Envía EOI al PIC (para indicar fin de la interrupción).
/// Útil si en algún momento lo quieres invocar manualmente.
pub unsafe fn send_eoi() {
    outb(0x20, 0x20); // EOI al maestro
                      // Si fuera necesario para IRQ>7, enviar EOI también al esclavo (0xA0)
}


