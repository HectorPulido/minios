// File: ./src/drivers/graphics.rs
use vga::colors::Color16;
use vga::writers::{Graphics640x480x16, GraphicsWriter, PrimitiveDrawing};

/// Consola gráfica dentro de una ventana
pub struct GraphicsConsole {
    mode: Graphics640x480x16,
    pub cursor_x: u32,
    pub cursor_y: u32,
    pub fg: Color16,
    pub bg: Color16,
    pub win_x: u32,
    pub win_y: u32,
    pub win_w: u32,
    pub win_h: u32,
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
        for dy in 0..8 {
            self.mode.draw_line(
                (self.cursor_x as isize, (self.cursor_y + dy) as isize),
                ((self.cursor_x + 7) as isize, (self.cursor_y + dy) as isize),
                self.bg,
            );
        }
    }

    /// Dibuja una cruz de 11×11 centrada en (x,y) relativo al área interna
    pub fn draw_mouse_cursor(&mut self, x: i32, y: i32) {
        let cx = (self.win_x as i32 + 2) + x;
        let cy = (self.win_y as i32 + 24) + y;
        let len = 5;
        // Línea horizontal
        self.mode.draw_line(
            ((cx - len) as isize, cy as isize),
            ((cx + len) as isize, cy as isize),
            self.fg,
        );
        // Línea vertical
        self.mode.draw_line(
            (cx as isize, (cy - len) as isize),
            (cx as isize, (cy + len) as isize),
            self.fg,
        );
    }

    /// Borra la cruz (pintándola en color de fondo)
    pub fn clear_mouse_cursor(&mut self, x: i32, y: i32) {
        let cx = (self.win_x as i32 + 2) + x;
        let cy = (self.win_y as i32 + 24) + y;
        let len = 5;
        self.mode.draw_line(
            ((cx - len) as isize, cy as isize),
            ((cx + len) as isize, cy as isize),
            self.bg,
        );
        self.mode.draw_line(
            (cx as isize, (cy - len) as isize),
            (cx as isize, (cy + len) as isize),
            self.bg,
        );
    }
}
