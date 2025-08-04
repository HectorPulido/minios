// File: ./src/drivers/mouse.rs
use crate::arch_x86_64::{
    idt::register_handler,
    pic::{inb, outb},
};
use crate::drivers::graphics::GraphicsConsole;

/// Espera hasta que el buffer de entrada del controlador PS/2 esté vacío
fn wait_input_empty() {
    while unsafe { inb(0x64) & 0x02 } != 0 {}
}

/// Espera hasta que el buffer de salida del controlador PS/2 esté lleno
fn wait_output_full() {
    while unsafe { inb(0x64) & 0x01 } == 0 {}
}

/// Lee un byte de datos del ratón/teclado (puerto 0x60)
fn read_data() -> u8 {
    wait_output_full();
    unsafe { inb(0x60) }
}

static mut MOUSE_CONSOLE: *mut GraphicsConsole = core::ptr::null_mut();
static mut PACKET: [u8; 3] = [0; 3];
static mut PACKET_IDX: usize = 0;
static mut MOUSE_X: i32 = 0;
static mut MOUSE_Y: i32 = 0;
static mut PREV_X: i32 = -1;
static mut PREV_Y: i32 = -1;

/// Handler de IRQ12 (PS/2 mouse)
#[no_mangle]
extern "C" fn mouse_interrupt_handler() {
    unsafe {
        let byte = inb(0x60);
        // EOI: esclavo → maestro
        outb(0xA0, 0x20);
        outb(0x20, 0x20);

        PACKET[PACKET_IDX] = byte;
        PACKET_IDX += 1;
        if PACKET_IDX < 3 {
            return;
        }

        let dx = (PACKET[1] as i8) as i32;
        let dy = (PACKET[2] as i8) as i32;
        let console = &mut *MOUSE_CONSOLE;

        MOUSE_X = (MOUSE_X + dx)
            .clamp(0, (console.win_w as i32 - 4) - 1);
        MOUSE_Y = (MOUSE_Y - dy)
            .clamp(0, (console.win_h as i32 - 26) - 1);

        if PREV_X >= 0 && PREV_Y >= 0 {
            console.clear_mouse_cursor(PREV_X, PREV_Y);
        }
        console.draw_mouse_cursor(MOUSE_X, MOUSE_Y);

        PREV_X = MOUSE_X;
        PREV_Y = MOUSE_Y;
        PACKET_IDX = 0;
    }
}

/// Handler “espurio” para IRQ7 (vector 0x27)
#[no_mangle]
extern "C" fn spurious_master() {
    unsafe {
        // Solo EOI al maestro
        outb(0x20, 0x20);
    }
}

/// Handler “espurio” para IRQ15 (vector 0x2F)
#[no_mangle]
extern "C" fn spurious_slave() {
    unsafe {
        // EOI esclavo → maestro
        outb(0xA0, 0x20);
        outb(0x20, 0x20);
    }
}

/// Inicializa el PS/2 mouse y registra IRQ12 (+ handlers espurios)
pub unsafe fn init_mouse(console: &mut GraphicsConsole) {
    MOUSE_CONSOLE = console as *mut _;

    // --- 0) Configurar byte de comando PS/2: habilita IRQ1 e IRQ12 ---
    wait_input_empty();
    outb(0x64, 0x20);          // pedir byte de comando
    wait_output_full();
    let mut cmd = inb(0x60);   // leerlo
    cmd |= 0x01 | 0x02;        // bit0=teclado, bit1=ratón
    wait_input_empty();
    outb(0x64, 0x60);          // preparar escritura
    wait_input_empty();
    outb(0x60, cmd);           // escribir nuevo byte

    // --- 1) Desenmascarar cascade (IRQ2) en master PIC ---
    let mut m = inb(0x21);
    m &= !(1 << 2);
    outb(0x21, m);

    // --- 2) Habilitar PS/2 auxiliar (ratón) ---
    wait_input_empty();
    outb(0x64, 0xA8);

    // --- 3) Desenmascarar IRQ12 en slave PIC ---
    let mut s = inb(0xA1);
    s &= !(1 << (12 - 8));
    outb(0xA1, s);

    // --- 4) Registrar handlers ---
    // Mouse (IRQ12 → vector 0x20+12=0x2C)
    register_handler(0x2C, mouse_interrupt_handler as u64, 0x08, 0x8E00);
    // Espurios IRQ7 (0x27) y IRQ15 (0x2F)
    register_handler(0x27, spurious_master     as u64, 0x08, 0x8E00);
    register_handler(0x2F, spurious_slave      as u64, 0x08, 0x8E00);

    // --- 5) Configurar el ratón y consumir ACKs ---
    // a) Set defaults
    wait_input_empty();
    outb(0x64, 0xD4);
    wait_input_empty();
    outb(0x60, 0xF6);
    let _ = read_data(); // descarta 0xFA
    // b) Enable streaming
    wait_input_empty();
    outb(0x64, 0xD4);
    wait_input_empty();
    outb(0x60, 0xF4);
    let _ = read_data(); // descarta 0xFA
}
