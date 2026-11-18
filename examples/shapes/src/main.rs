//! shapes: a tour of macroquad drawing on wasmcart. Shapes, lines, polygons,
//! text at several sizes, a texture loaded from the cart's assets, a texture
//! generated in code, and a render target, all moving so a screenshot shows
//! the frame loop is live.
//!
//! Plain macroquad: nothing in this file knows it runs in a cart.

use macroquad::prelude::*;

fn window_conf() -> Conf {
    Conf {
        window_title: "shapes".to_owned(),
        window_width: 960,
        window_height: 540,
        ..Default::default()
    }
}

/// A 32x32 checkerboard with a diagonal gradient, made in code.
fn checker() -> Texture2D {
    let mut img = Image::gen_image_color(32, 32, BLANK);
    for y in 0..32u32 {
        for x in 0..32u32 {
            let on = ((x / 8) + (y / 8)) % 2 == 0;
            let g = (x + y) as f32 / 62.0;
            let c = if on {
                Color::new(0.95, 0.35 + 0.4 * g, 0.55, 1.0)
            } else {
                Color::new(0.15, 0.2 + 0.3 * g, 0.35, 1.0)
            };
            img.set_pixel(x, y, c);
        }
    }
    let t = Texture2D::from_image(&img);
    t.set_filter(FilterMode::Nearest);
    t
}

#[macroquad::main(window_conf)]
async fn main() {
    let emblem = load_texture("assets/emblem.png").await.unwrap();
    let checker = checker();
    let target = render_target(160, 90);
    target.texture.set_filter(FilterMode::Nearest);

    loop {
        let t = get_time() as f32;
        let (w, h) = (screen_width(), screen_height());

        // A small scene drawn into the render target, then scaled up.
        set_camera(&Camera2D {
            zoom: vec2(2.0 / 160.0, 2.0 / 90.0),
            target: vec2(80.0, 45.0),
            render_target: Some(target.clone()),
            ..Default::default()
        });
        clear_background(Color::from_rgba(30, 20, 50, 255));
        for i in 0..6 {
            let a = t * 1.5 + i as f32;
            draw_circle(80.0 + 50.0 * a.cos(), 45.0 + 25.0 * a.sin(), 6.0, hsl(i as f32 / 6.0));
        }
        set_default_camera();

        clear_background(Color::from_rgba(18, 24, 38, 255));

        // Background grid.
        for i in 0..=24 {
            let x = i as f32 * w / 24.0;
            draw_line(x, 0.0, x, h, 1.0, Color::from_rgba(40, 52, 76, 255));
        }
        for i in 0..=14 {
            let y = i as f32 * h / 14.0;
            draw_line(0.0, y, w, y, 1.0, Color::from_rgba(40, 52, 76, 255));
        }

        // Shapes row.
        draw_rectangle(40.0, 60.0, 120.0, 80.0, Color::from_rgba(230, 70, 70, 255));
        draw_rectangle_lines(180.0, 60.0, 120.0, 80.0, 4.0, Color::from_rgba(250, 200, 80, 255));
        draw_circle(380.0, 100.0, 40.0, Color::from_rgba(80, 200, 120, 255));
        draw_circle_lines(480.0, 100.0, 40.0, 3.0, Color::from_rgba(120, 180, 255, 255));
        draw_triangle(
            vec2(560.0, 140.0),
            vec2(620.0, 60.0),
            vec2(680.0, 140.0),
            Color::from_rgba(200, 120, 255, 255),
        );
        draw_poly(780.0, 100.0, 6, 42.0, t * 40.0, Color::from_rgba(255, 140, 60, 255));
        draw_poly_lines(880.0, 100.0, 5, 40.0, -t * 40.0, 3.0, WHITE);

        // Text.
        draw_text("macroquad on wasmcart", 40.0, 200.0, 48.0, WHITE);
        draw_text("shapes, text, textures, render targets", 40.0, 236.0, 28.0, LIGHTGRAY);
        let fps = format!("{} fps  t={:.1}s", get_fps(), t);
        draw_text(&fps, 40.0, 266.0, 22.0, Color::from_rgba(120, 220, 160, 255));

        // Textures: the emblem from assets spins and orbits.
        draw_texture_ex(
            &emblem,
            200.0 + 120.0 * (t * 0.8).cos() - 48.0,
            390.0 + 40.0 * (t * 0.8).sin() - 48.0,
            WHITE,
            DrawTextureParams {
                dest_size: Some(vec2(96.0, 96.0)),
                rotation: t,
                ..Default::default()
            },
        );
        draw_texture_ex(
            &checker,
            420.0,
            320.0,
            WHITE,
            DrawTextureParams {
                dest_size: Some(vec2(128.0, 128.0)),
                ..Default::default()
            },
        );
        draw_texture_ex(
            &target.texture,
            600.0,
            300.0,
            WHITE,
            DrawTextureParams {
                dest_size: Some(vec2(320.0, 180.0)),
                flip_y: true,
                ..Default::default()
            },
        );
        draw_rectangle_lines(600.0, 300.0, 320.0, 180.0, 2.0, WHITE);

        // A bar that sweeps across the bottom.
        let x = (t * 0.25).fract() * w;
        draw_rectangle(x - 30.0, h - 24.0, 60.0, 12.0, YELLOW);

        next_frame().await
    }
}

fn hsl(h: f32) -> Color {
    let f = |n: f32| {
        let k = (n + h * 12.0) % 12.0;
        0.5 - 0.5 * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0)
    };
    Color::new(f(0.0), f(8.0), f(4.0), 1.0)
}
