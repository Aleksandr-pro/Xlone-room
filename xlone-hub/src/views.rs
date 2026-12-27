use crate::{
    app::{FolderCard, HubApp, NoticeKind, View},
    folder::{FolderItem, FolderLabel, MAX_ITEMS},
    theme,
};
use eframe::egui::{self, Align2, Color32, FontId, RichText, Sense, Stroke};
use std::time::Instant;

const AREA_CARD_WIDTH: f32 = 220.0;
const ITEM_TILE_WIDTH: f32 = 126.0;

impl eframe::App for HubApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        theme::apply_style(ctx);
        self.panel_animation = ctx.animate_bool_with_time(
            egui::Id::new("xlone_modal_open"),
            true,
            0.24,
        );

        // The window itself is the modal. Clicking the desktop or another
        // application takes focus away and closes it, just like clicking outside
        // a normal modal dialog. Native file pickers are explicitly guarded.
        let focused = ctx.input(|input| input.focused);
        if focused {
            self.had_focus = true;
        }
        let focus_lost = ctx.input(|input| {
            input.events.iter().any(|event| {
                matches!(event, egui::Event::WindowFocused(false))
            })
        });
        let guarded = self
            .focus_loss_guard
            .map(|until| Instant::now() < until)
            .unwrap_or(false);
        if focus_lost && self.had_focus && !guarded {
            ctx.send_viewport_cmd(egui::ViewportCommand::Close);
        }

        let eased = 1.0 - (1.0 - self.panel_animation.clamp(0.0, 1.0)).powi(3);
        egui::CentralPanel::default()
            .frame(
                egui::Frame::none()
                    .fill(theme::modal_fill(eased))
                    .stroke(Stroke::new(1.0_f32, theme::modal_border(eased)))
                    .rounding(18.0)
                    .inner_margin(22.0),
            )
            .show(ctx, |ui| {
                ui.set_opacity(eased);
                match self.view {
                    View::Setup => self.render_setup(ui),
                    View::Areas => self.render_areas(ui),
                    View::NewArea => self.render_new_area(ui),
                    View::Folder => self.render_folder(ui),
                }
            });

        self.render_notice(ctx);
    }

    fn clear_color(&self, _visuals: &egui::Visuals) -> [f32; 4] {
        [0.055, 0.065, 0.10, 1.0]
    }
}

impl HubApp {
    fn render_header(&mut self, ui: &mut egui::Ui, title: &str) {
        ui.horizontal(|ui| {
            ui.label(
                RichText::new(title)
                    .size(23.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("×").on_hover_text("Закрыть окно").clicked() {
                    ui.ctx().send_viewport_cmd(egui::ViewportCommand::Close);
                }
            });
        });
        ui.add_space(4.0);
        ui.separator();
        ui.add_space(14.0);
    }

    fn render_setup(&mut self, ui: &mut egui::Ui) {
        self.render_header(ui, "Xlone");
        ui.vertical_centered(|ui| {
            ui.add_space(36.0);
            ui.label(
                RichText::new("Области на вашем рабочем столе")
                    .size(28.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.add_space(12.0);
            ui.label(
                RichText::new("Одна установка — без командной строки и PowerShell.")
                    .size(14.0)
                    .color(theme::muted_text()),
            );
            ui.add_space(24.0);
            ui.label("1. Нажмите «Установить».");
            ui.label("2. Нажмите правую кнопку по рабочему столу.");
            ui.label("3. Выберите «Xlone: новая область».");
            ui.add_space(26.0);
            if self.installed {
                ui.label(
                    RichText::new("Установлено ✓")
                        .size(15.0)
                        .strong()
                        .color(theme::success_text()),
                );
                ui.add_space(12.0);
                if ui.button("Открыть области").clicked() {
                    self.show_areas();
                }
            } else if ui.button("Установить").clicked() {
                self.install();
            }
            ui.add_space(10.0);
            if ui.button("Закрыть").clicked() {
                ui.ctx().send_viewport_cmd(egui::ViewportCommand::Close);
            }
        });
    }

    fn render_areas(&mut self, ui: &mut egui::Ui) {
        self.render_header(ui, "Мои области");
        ui.horizontal(|ui| {
            if ui.button("+ Новая область").clicked() {
                self.open_new_folder_dialog();
            }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("Обновить").clicked() {
                    self.refresh();
                }
            });
        });
        ui.add_space(8.0);
        ui.add(
            egui::TextEdit::singleline(&mut self.search_input)
                .hint_text("Найти область...")
                .desired_width(250.0),
        );
        ui.add_space(8.0);
        ui.label(
            RichText::new("Области — обычные папки на рабочем столе")
                .size(12.0)
                .color(theme::muted_text()),
        );
        ui.add_space(14.0);

        let query = self.search_input.trim().to_lowercase();
        let cards: Vec<FolderCard> = self
            .folders
            .iter()
            .filter(|card| card.folder.name.to_lowercase().contains(&query))
            .cloned()
            .collect();

        egui::ScrollArea::vertical()
            .id_source("areas_list")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.horizontal_wrapped(|ui| {
                    for card in &cards {
                        self.render_area_card(ui, card);
                    }
                    if query.is_empty() {
                        self.render_new_area_card(ui);
                    }
                });
                if cards.is_empty() && !query.is_empty() {
                    ui.label("Ничего не найдено.");
                }
            });
    }

    fn render_area_card(&mut self, ui: &mut egui::Ui, card: &FolderCard) {
        let color = theme::label_color(card.label);
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, color))
            .rounding(16.0)
            .inner_margin(14.0)
            .show(ui, |ui| {
                ui.set_width(AREA_CARD_WIDTH);
                ui.label(
                    RichText::new(short_name(&card.folder.name, 24))
                        .size(18.0)
                        .strong()
                        .color(theme::primary_text()),
                );
                ui.add_space(5.0);
                ui.label(
                    RichText::new(format!("{} из 16 объектов", card.items.len()))
                        .size(12.0)
                        .color(theme::muted_text()),
                );
                ui.add_space(10.0);
                if ui.button("Открыть").clicked() {
                    self.select_folder(&card.folder);
                }
            });
        ui.add_space(12.0);
    }

    fn render_new_area_card(&mut self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(16.0)
            .inner_margin(14.0)
            .show(ui, |ui| {
                ui.set_width(AREA_CARD_WIDTH);
                ui.label(
                    RichText::new("+")
                        .size(30.0)
                        .strong()
                        .color(theme::accent()),
                );
                ui.add_space(4.0);
                if ui.button("Новая область").clicked() {
                    self.open_new_folder_dialog();
                }
            });
        ui.add_space(12.0);
    }

    fn render_new_area(&mut self, ui: &mut egui::Ui) {
        self.render_header(ui, "Новая область");
        ui.vertical_centered(|ui| {
            ui.add_space(48.0);
            ui.label(
                RichText::new("Название новой папки на рабочем столе")
                    .size(16.0)
                    .color(theme::primary_text()),
            );
            ui.add_space(14.0);
            let response = ui.add(
                egui::TextEdit::singleline(&mut self.new_folder_name)
                    .hint_text("Например, Мои программы")
                    .desired_width(320.0),
            );
            ui.add_space(16.0);
            ui.horizontal(|ui| {
                let enter = response.lost_focus() && ui.input(|input| input.key_pressed(egui::Key::Enter));
                if ui.button("Создать").clicked() || enter {
                    self.create_folder();
                }
                if ui.button("Отмена").clicked() {
                    self.show_areas();
                }
            });
        });
    }

    fn render_folder(&mut self, ui: &mut egui::Ui) {
        let Some(card) = self.selected_card().cloned() else {
            self.show_areas();
            return;
        };
        self.render_header(ui, "Область");
        ui.horizontal(|ui| {
            if ui.button("← Области").clicked() {
                self.show_areas();
            }
            ui.label(
                RichText::new(&card.folder.name)
                    .size(22.0)
                    .strong()
                    .color(theme::label_color(card.label)),
            );
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("+ Добавить").clicked() {
                    self.add_items();
                }
            });
        });
        ui.add_space(10.0);

        ui.horizontal(|ui| {
            ui.label("Название");
            ui.add(
                egui::TextEdit::singleline(&mut self.rename_input).desired_width(220.0),
            );
            if ui.button("Сохранить").clicked() {
                self.rename_selected();
            }
        });
        ui.add_space(6.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Цвет")
                    .size(11.0)
                    .strong()
                    .color(theme::muted_text()),
            );
            for label in FolderLabel::ALL {
                let selected = card.label == label;
                if ui
                    .selectable_label(
                        selected,
                        RichText::new(theme::label_name(label))
                            .size(11.0)
                            .color(theme::label_color(label)),
                    )
                    .clicked()
                {
                    self.set_label(label);
                }
            }
        });
        ui.add_space(12.0);

        egui::ScrollArea::vertical()
            .id_source("area_items_grid")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                egui::Grid::new("area_items_grid_4x4")
                    .num_columns(4)
                    .spacing([10.0, 10.0])
                    .show(ui, |ui| {
                        for index in 0..MAX_ITEMS {
                            if let Some(item) = card.items.get(index) {
                                self.render_item_tile(ui, &card, item);
                            } else {
                                self.render_empty_item_slot(ui);
                            }
                            if (index + 1) % 4 == 0 {
                                ui.end_row();
                            }
                        }
                    });
            });
    }

    fn render_item_tile(&mut self, ui: &mut egui::Ui, card: &FolderCard, item: &FolderItem) {
        let color = theme::label_color(card.label);
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(13.0)
            .inner_margin(9.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                let (rect, _) = ui.allocate_exact_size(
                    egui::vec2(32.0, 32.0),
                    Sense::hover(),
                );
                ui.painter().rect_filled(rect, 9.0, color);
                ui.painter().text(
                    rect.center(),
                    Align2::CENTER_CENTER,
                    initial(&item.name),
                    FontId::proportional(15.0),
                    Color32::WHITE,
                );
                ui.add_space(4.0);
                ui.label(
                    RichText::new(short_name(&item.name, 15))
                        .size(11.0)
                        .strong()
                        .color(theme::primary_text()),
                );
                ui.add_space(4.0);
                ui.horizontal(|ui| {
                    if ui.small_button("Открыть").clicked() {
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

    fn render_empty_item_slot(&mut self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(theme::empty_slot_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(13.0)
            .inner_margin(9.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                ui.vertical_centered(|ui| {
                    ui.add_space(12.0);
                    if ui.button("+").clicked() {
                        self.add_items();
                    }
                    ui.add_space(3.0);
                    ui.label(
                        RichText::new("свободно")
                            .size(10.0)
                            .color(theme::muted_text()),
                    );
                });
            });
    }

    fn render_notice(&self, ctx: &egui::Context) {
        let Some(notice) = self.notice.clone() else {
            return;
        };
        let color = match notice.kind {
            NoticeKind::Success => theme::success_text(),
            NoticeKind::Error => theme::error_text(),
            NoticeKind::Info => theme::muted_text(),
        };
        egui::Area::new(egui::Id::new("xlone_notice"))
            .anchor(egui::Align2::RIGHT_BOTTOM, [-12.0_f32, -12.0_f32])
            .show(ctx, |ui| {
                egui::Frame::none()
                    .fill(theme::panel_fill())
                    .stroke(Stroke::new(1.0_f32, theme::border_color()))
                    .rounding(10.0)
                    .inner_margin(8.0)
                    .show(ui, |ui| {
                        ui.label(
                            RichText::new(notice.text)
                                .size(11.0)
                                .color(color),
                        );
                    });
            });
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
