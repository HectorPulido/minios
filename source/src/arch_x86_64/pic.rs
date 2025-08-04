use core::arch::asm;

/// Escribe un byte en un puerto
pub unsafe fn outb(port: u16, val: u8) {
    asm!("out dx, al", in("dx") port, in("al") val);
}

/// Lee un byte de un puerto
pub unsafe fn inb(port: u16) -> u8 {
    let val: u8;
    asm!("in al, dx", in("dx") port, out("al") val);
    val
}

/// Remapea el PIC maestro/esclavo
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

    // Desmascarar todo por defecto
    outb(0x21, 0x00);
    outb(0xA1, 0x00);
}

/// Sólo teclado (IRQ1) → desmascara bit 1
pub unsafe fn enable_keyboard_irq() {
    outb(0x21, 0xFD); // 1111_1101
}

/// Teclado + ratón  
///  - IRQ2 (cascada) en maestro  
///  - IRQ12 en esclavo
pub unsafe fn enable_mouse_irq() {
    // Maestro: desmascarar IRQ2
    let mut master = inb(0x21);
    master &= !(1 << 2);
    outb(0x21, master);

    // Esclavo: desmascarar IRQ12 (12‑8 = bit 4)
    let mut slave = inb(0xA1);
    slave &= !(1 << 4);
    outb(0xA1, slave);
}

/// Envía EOI manualmente (si alguna vez lo necesitas)
pub unsafe fn send_eoi() {
    outb(0x20, 0x20);
}
