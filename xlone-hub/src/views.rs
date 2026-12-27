use crate::{
    app::{FolderCard, HubApp, NoticeKind, View},
    folder::{FolderItem, FolderLabel},
    theme,
};
use eframe::egui::{self, Align2, Color32, FontId, RichText, Sense, Stroke};

const AREA_CARD_WIDTH: f32 = 142.0;
const ITEM_TILE_WIDTH: f32 = 105.0;
const ISLAND_WIDTH: f32 = 780.0;

impl eframe::App for HubApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        theme::apply_style(ctx);
        self.panel_animation = ctx.animate_bool_with_time(
            egui::Id::new("xlone_island_open"),
            true,
            0.22,
        );

        // Place the island near the top center once. After that the user can
        // drag it anywhere on the desktop; it remains a floating widget.
        if !self.positioned {
            let screen = ctx.screen_rect();
            ctx.send_viewport_cmd(egui::ViewportCommand::OuterPosition(egui::pos2(
                screen.center().x - ISLAND_WIDTH / 2.0,
                screen.min.y + 16.0,
            )));
            self.positioned = true;
        }

        let eased = 1.0 - (1.0 - self.panel_animation.clamp(0.0, 1.0)).powi(3);
        egui::CentralPanel::default()
            .frame(
                egui::Frame::none()
                    .fill(Color32::TRANSPARENT)
                    .inner_margin(8.0),
            )
            .show(ctx, |ui| {
                egui::Frame::none()
                    .fill(theme::island_fill(eased))
                    .stroke(Stroke::new(1.0_f32, theme::island_border(eased)))
                    .rounding(24.0)
                    .inner_margin(12.0)
                    .show(ui, |ui| {
                        ui.set_opacity(eased);
                        match self.view {
                            View::Island => self.render_island(ui),
                            View::Area => self.render_area(ui),
                        }
                        ui.add_space(5.0);
                        self.render_notice(ui);
                    });
            });
    }

    fn clear_color(&self, _visuals: &egui::Visuals) -> [f32; 4] {
        [0.0; 4]
    }
}

impl HubApp {
    fn render_header(&mut self, ui: &mut egui::Ui, title: &str) {
        ui.horizontal(|ui| {
            let drag = ui.add(
                egui::Label::new(
                    RichText::new("Xlone")
                        .size(17.0)
                        .strong()
                        .color(theme::accent()),
                )
                .sense(Sense::click_and_drag()),
            );
            if drag.drag_started() {
                ui.ctx().send_viewport_cmd(egui::ViewportCommand::StartDrag);
            }
            let _ = drag.on_hover_text("Перетащите остров за этот заголовок");
            ui.label(
                RichText::new(title)
                    .size(14.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("×").on_hover_text("Скрыть остров").clicked() {
                    ui.ctx().send_viewport_cmd(egui::ViewportCommand::Close);
                }
            });
        });
        ui.add_space(3.0);
        ui.separator();
        ui.add_space(9.0);
    }

    fn render_island(&mut self, ui: &mut egui::Ui) {
        self.render_header(ui, "Мой остров");
        ui.horizontal(|ui| {
            if ui.button("+ Новая область").clicked() {
                self.create_area_immediately();
            }
            ui.label(
                RichText::new("Папки и программы прямо на рабочем столе")
                    .size(11.0)
                    .color(theme::muted_text()),
            );
        });
        ui.add_space(10.0);

        if self.folders.is_empty() {
            ui.vertical_centered(|ui| {
                ui.add_space(12.0);
                ui.label(
                    RichText::new("Здесь будут ваши области")
                        .size(18.0)
                        .strong()
                        .color(theme::primary_text()),
                );
                ui.add_space(5.0);
                ui.label(
                    RichText::new("Правый клик по рабочему столу → «Xlone: новая область»")
                        .size(11.0)
                        .color(theme::muted_text()),
                );
                ui.add_space(8.0);
                if ui.button("Создать первую область").clicked() {
                    self.create_area_immediately();
                }
            });
            return;
        }

        egui::ScrollArea::horizontal()
            .id_source("island_areas")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.horizontal(|ui| {
                    let cards = self.folders.clone();
                    for card in &cards {
                        self.render_area_card(ui, card);
                    }
                    self.render_add_area_card(ui);
                });
            });
    }

    fn render_area_card(&mut self, ui: &mut egui::Ui, card: &FolderCard) {
        let color = theme::label_color(card.label);
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, color))
            .rounding(15.0)
            .inner_margin(10.0)
            .show(ui, |ui| {
                ui.set_width(AREA_CARD_WIDTH);
                ui.label(
                    RichText::new("▰")
                        .size(24.0)
                        .strong()
                        .color(color),
                );
                ui.add_space(2.0);
                ui.label(
                    RichText::new(short_name(&card.folder.name, 18))
                        .size(13.0)
                        .strong()
                        .color(theme::primary_text()),
                );
                ui.label(
                    RichText::new(format!("{} из 16", card.items.len()))
                        .size(10.0)
                        .color(theme::muted_text()),
                );
                ui.add_space(4.0);
                if ui.small_button("Открыть").clicked() {
                    self.select_folder(&card.folder);
                }
            });
        ui.add_space(8.0);
    }

    fn render_add_area_card(&mut self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(theme::empty_slot_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(15.0)
            .inner_margin(10.0)
            .show(ui, |ui| {
                ui.set_width(AREA_CARD_WIDTH);
                ui.vertical_centered(|ui| {
                    ui.add_space(15.0);
                    if ui.button("+").clicked() {
                        self.create_area_immediately();
                    }
                    ui.add_space(4.0);
                    ui.label("Новая область");
                });
            });
    }

    fn render_area(&mut self, ui: &mut egui::Ui) {
        let Some(card) = self.selected_card().cloned() else {
            self.show_island();
            return;
        };
        self.render_header(ui, "Область");
        ui.horizontal(|ui| {
            if ui.button("← Остров").clicked() {
                self.show_island();
            }
            ui.add(
                egui::TextEdit::singleline(&mut self.rename_input).desired_width(220.0),
            );
            if ui.button("✓").on_hover_text("Сохранить название").clicked() {
                self.rename_selected();
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("+ Добавить").clicked() {
                    self.add_items();
                }
            });
        });
        ui.add_space(5.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Цвет")
                    .size(10.0)
                    .color(theme::muted_text()),
            );
            for label in FolderLabel::ALL {
                if ui
                    .small_button(
                        RichText::new(theme::label_name(label))
                            .size(10.0)
                            .color(theme::label_color(label)),
                    )
                    .clicked()
                {
                    self.set_label(label);
                }
            }
        });
        ui.add_space(8.0);

        let items = card.items.clone();
        egui::ScrollArea::vertical()
            .id_source("island_items")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                egui::Grid::new("island_items_grid")
                    .num_columns(6)
                    .spacing([8.0, 8.0])
                    .show(ui, |ui| {
                        let mut index = 0;
                        for item in &items {
                            self.render_item_tile(ui, &card, item);
                            index += 1;
                            if index % 6 == 0 {
                                ui.end_row();
                            }
                        }
                        self.render_add_item_tile(ui);
                        ui.end_row();
                    });
            });
    }

    fn render_item_tile(&mut self, ui: &mut egui::Ui, card: &FolderCard, item: &FolderItem) {
        let color = theme::label_color(card.label);
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(12.0)
            .inner_margin(7.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                let (rect, _) = ui.allocate_exact_size(
                    egui::vec2(27.0, 27.0),
                    Sense::hover(),
                );
                ui.painter().rect_filled(rect, 8.0, color);
                ui.painter().text(
                    rect.center(),
                    Align2::CENTER_CENTER,
                    initial(&item.name),
                    FontId::proportional(13.0),
                    Color32::WHITE,
                );
                ui.add_space(3.0);
                ui.horizontal(|ui| {
                    if ui
                        .button(
                            RichText::new(short_name(&item.name, 12))
                                .size(10.0)
                                .strong()
                                .color(theme::primary_text()),
                        )
                        .on_hover_text("Запустить")
                        .clicked()
                    {
                        self.open_item(item);
                    }
                    if ui
                        .small_button("×")
                        .on_hover_text("Убрать ярлык; исходник останется")
                        .clicked()
                    {
                        self.remove_item(item);
                    }
                });
            });
    }

    fn render_add_item_tile(&mut self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(theme::empty_slot_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(12.0)
            .inner_margin(7.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                ui.vertical_centered(|ui| {
                    ui.add_space(12.0);
                    if ui.button("+").clicked() {
                        self.add_items();
                    }
                    ui.label(
                        RichText::new("добавить")
                            .size(10.0)
                            .color(theme::muted_text()),
                    );
                });
            });
    }

    fn render_notice(&self, ui: &mut egui::Ui) {
        let Some(notice) = self.notice.clone() else {
            return;
        };
        let color = match notice.kind {
            NoticeKind::Success => theme::success_text(),
            NoticeKind::Error => theme::error_text(),
            NoticeKind::Info => theme::muted_text(),
        };
        ui.label(
            RichText::new(notice.text)
                .size(10.0)
                .color(color),
        );
    }
}

fn initial(name: &str) -> String {
    name.chars()
        .next()
        .unwrap_or('•')
        .to_uppercase()
        .to_string()
}

fn short_name(name: &str, max_chars: usize) -> String {
    let mut chars = name.chars();
    let prefix: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{prefix}…")
    } else {
        prefix
    }
}
