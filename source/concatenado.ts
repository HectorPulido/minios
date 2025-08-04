// File: ./src/main.rs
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


// File: ./src/drivers/graphics.rs
use vga::colors::Color16;
use vga::writers::{Graphics640x480x16, GraphicsWriter, PrimitiveDrawing};

/// Consola gráfica dentro de una ventana
pub struct GraphicsConsole {
    mode: Graphics640x480x16,
    pub cursor_x: u32,
    pub cursor_y: u32,
    fg: Color16,
    bg: Color16,
    win_x: u32,
    win_y: u32,
    win_w: u32,
    win_h: u32,
}

impl GraphicsConsole {
    /// Crea y dibuja una ventana en pantalla
    pub fn new_window(win_x: isize, win_y: isize, win_w: isize, win_h: isize, title: &str) -> Self {
        let mut mode = Graphics640x480x16::new();
        mode.set_mode();

        // Colores
        let border = Color16::White;
        let title_bg = Color16::Blue;
        let bg = Color16::Black;
        let close_bg = Color16::Red;
        let fg = Color16::White;

        mode.clear_screen(bg);

        // Convertir a u32
        let x = win_x as u32;
        let y = win_y as u32;
        let w = win_w as u32;
        let h = win_h as u32;

        // Helper para rectángulo relleno
        fn fill_rect(
            mode: &mut Graphics640x480x16,
            x: u32,
            y: u32,
            w: u32,
            h: u32,
            color: Color16,
        ) {
            for dy in 0..h {
                mode.draw_line(
                    (x as isize, (y + dy) as isize),
                    ((x + w - 1) as isize, (y + dy) as isize),
                    color,
                );
            }
        }

        // 1) Borde exterior (2px)
        fill_rect(&mut mode, x, y, w, 2, border);
        fill_rect(&mut mode, x, y + h - 2, w, 2, border);
        fill_rect(&mut mode, x, y, 2, h, border);
        fill_rect(&mut mode, x + w - 2, y, 2, h, border);

        // 2) Barra de título (20px de alto)
        fill_rect(&mut mode, x + 2, y + 2, w - 4, 20, title_bg);
        let mut tx = x + 6;
        let ty = y + 6;
        for c in title.chars() {
            mode.draw_character(tx as usize, ty as usize, c, fg);
            tx += 8;
        }

        // 3) Botón de cerrar (20×20px)
        let btn_x = x + w - 22;
        let btn_y = y + 2;
        fill_rect(&mut mode, btn_x, btn_y, 20, 20, close_bg);
        mode.draw_line(
            ((btn_x + 4) as isize, (btn_y + 4) as isize),
            ((btn_x + 16) as isize, (btn_y + 16) as isize),
            fg,
        );
        mode.draw_line(
            ((btn_x + 16) as isize, (btn_y + 4) as isize),
            ((btn_x + 4) as isize, (btn_y + 16) as isize),
            fg,
        );

        // 4) Área interna limpia (bg)
        let inner_x = x + 2;
        let inner_y = y + 24;
        let inner_w = w - 4;
        let inner_h = h - 26;
        fill_rect(&mut mode, inner_x, inner_y, inner_w, inner_h, bg);

        // 5) Posición inicial del cursor (padding 5px)
        let cursor_x = inner_x + 5;
        let cursor_y = inner_y + 5;

        GraphicsConsole {
            mode,
            cursor_x,
            cursor_y,
            fg,
            bg,
            win_x: x,
            win_y: y,
            win_w: w,
            win_h: h,
        }
    }

    /// Escribe un carácter y avanza
    pub fn write_char(&mut self, c: char) {
        if c == '\n' {
            self.cursor_x = self.win_x + 2 + 5;
            self.cursor_y += 8;
            return;
        }
        self.mode
            .draw_character(self.cursor_x as usize, self.cursor_y as usize, c, self.fg);
        self.cursor_x += 8;
        let inner_x = self.win_x + 2;
        let inner_w = self.win_w - 4;
        if self.cursor_x + 8 > inner_x + inner_w {
            self.cursor_x = inner_x + 5;
            self.cursor_y += 8;
        }
    }

    pub fn write_string(&mut self, s: &str) {
        for c in s.chars() {
            self.write_char(c);
        }
    }

    pub fn write_line(&mut self, s: &str) {
        self.write_string(s);
        self.write_char('\n');
    }

    /// Borra el carácter anterior
    pub fn backspace(&mut self) {
        let inner_x = self.win_x + 2;
        if self.cursor_x > inner_x + 5 {
            self.cursor_x -= 8;
        } else if self.cursor_y > self.win_y + 24 + 5 {
            self.cursor_y -= 8;
            let inner_w = self.win_w - 4;
            self.cursor_x = inner_x + inner_w - ((inner_w) % 8);
        }
        // Borrar con líneas de fondo
        for dy in 0..8 {
            self.mode.draw_line(
                (self.cursor_x as isize, (self.cursor_y + dy) as isize),
                ((self.cursor_x + 7) as isize, (self.cursor_y + dy) as isize),
                self.bg,
            );
        }
    }
}


// File: ./src/drivers/mod.rs
pub mod keyboard;
pub mod graphics;
pub mod vga;

// File: ./src/drivers/keyboard.rs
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

// File: ./src/drivers/vga.rs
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


// File: ./src/arch_x86_64/idt.rs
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


// File: ./src/arch_x86_64/mod.rs
pub mod idt;
pub mod pic;
// Podrías agregar más cosas, como interrupts.rs, gdt.rs, etc.


// File: ./src/arch_x86_64/pic.rs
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


