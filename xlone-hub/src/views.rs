use crate::{
    app::{FolderCard, HubApp, NoticeKind, View},
    folder::{FolderItem, FolderLabel, MAX_ITEMS},
    theme,
};
use eframe::egui::{self, Align2, Color32, FontId, RichText, Sense, Stroke};

const FOLDER_CARD_SIZE: f32 = 240.0;
const ITEM_TILE_WIDTH: f32 = 112.0;

impl eframe::App for HubApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        theme::apply_style(ctx);
        self.panel_animation = ctx.animate_bool_with_time(
            egui::Id::new("xlone_desktop_panel_open"),
            matches!(self.view, View::Folder),
            0.32,
        );

        egui::CentralPanel::default()
            .frame(
                egui::Frame::none()
                    .fill(Color32::TRANSPARENT)
                    .inner_margin(14.0),
            )
            .show(ctx, |ui| {
                self.render_header(ui);
                ui.add_space(12.0);
                match self.view {
                    View::Desktop => self.render_desktop(ui),
                    View::Folder => self.render_folder(ui),
                }
            });

        self.render_notice(ctx);
        self.render_dialogs(ctx);
    }

    fn clear_color(&self, _visuals: &egui::Visuals) -> [f32; 4] {
        [0.0; 4]
    }
}

impl HubApp {
    fn render_header(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            let drag = ui.add(
                egui::Label::new(
                    RichText::new("xlone desktop")
                        .size(18.0)
                        .strong()
                        .color(theme::accent()),
                )
                .sense(Sense::click_and_drag()),
            );
            if drag.drag_started() {
                ui.ctx()
                    .send_viewport_cmd(egui::ViewportCommand::StartDrag);
            }
            let _ = drag.on_hover_text("Перетащите виджет за этот заголовок");

            ui.add_space(10.0);
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .button("×")
                    .on_hover_text("Закрыть виджет")
                    .clicked()
                {
                    ui.ctx()
                        .send_viewport_cmd(egui::ViewportCommand::Close);
                }
                if ui.button("Настройки").clicked() {
                    self.open_settings();
                }
                if ui.button("+ Папка").clicked() {
                    self.open_new_folder_dialog();
                }
            });
        });
        ui.add_space(3.0);
        ui.label(
            RichText::new("Ваши папки прямо на рабочем столе")
                .size(11.0)
                .color(theme::muted_text()),
        );
    }

    fn render_desktop(&mut self, ui: &mut egui::Ui) {
        // The background response sits behind the cards and provides a
        // right-click menu without blocking their normal left-click behavior.
        let background = ui.interact_bg(Sense::click());
        background.context_menu(|ui| {
            if ui.button("Новая область").clicked() {
                self.open_new_folder_dialog();
                ui.close_menu();
            }
            if ui.button("Настройки").clicked() {
                self.open_settings();
                ui.close_menu();
            }
            if ui.button("Закрыть панель").clicked() {
                ui.ctx().send_viewport_cmd(egui::ViewportCommand::Close);
                ui.close_menu();
            }
        });

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Рабочий стол")
                    .size(25.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.label(
                RichText::new(format!("  {}", self.folders.len()))
                    .size(14.0)
                    .strong()
                    .color(theme::accent()),
            );
            ui.add_space(8.0);
            ui.add(
                egui::TextEdit::singleline(&mut self.search_input)
                    .hint_text("Найти папку...")
                    .desired_width(180.0),
            );
        });
        ui.add_space(4.0);
        ui.label(
            RichText::new("Квадратные папки со скруглениями · внутри до 16 объектов")
                .size(12.0)
                .color(theme::muted_text()),
        );
        ui.add_space(12.0);

        let query = self.search_input.trim().to_lowercase();
        let cards: Vec<FolderCard> = self
            .folders
            .iter()
            .filter(|card| card.folder.name.to_lowercase().contains(&query))
            .cloned()
            .collect();

        if !query.is_empty() && cards.is_empty() {
            self.render_no_results(ui);
            return;
        }

        egui::ScrollArea::vertical()
            .id_source("desktop_widget_folders")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.horizontal_wrapped(|ui| {
                    for card in &cards {
                        self.render_folder_card(ui, card);
                    }
                    if query.is_empty() {
                        self.render_new_folder_card(ui);
                    }
                });
            });
    }

    fn render_folder_card(&mut self, ui: &mut egui::Ui, card: &FolderCard) {
        let color = theme::label_color(card.label);
        let (rect, response) = ui.allocate_exact_size(
            egui::vec2(FOLDER_CARD_SIZE, FOLDER_CARD_SIZE),
            Sense::click(),
        );
        response.context_menu(|ui| {
            if ui.button("Открыть область").clicked() {
                self.select_folder(&card.folder);
                ui.close_menu();
            }
        });

        // Allocate the card itself so its width and height stay equal even
        // when a folder name is long.
        ui.painter()
            .rect_filled(rect, 18.0, theme::panel_fill());
        ui.painter()
            .rect_stroke(rect, 18.0, Stroke::new(1.5_f32, color));

        let mut content = ui.child_ui(
            rect.shrink(14.0),
            egui::Layout::top_down(egui::Align::Min),
        );
        content.spacing_mut().item_spacing = egui::vec2(6.0, 0.0);
        render_mini_grid(&mut content, card);
        content.add_space(8.0);
        let title = content.selectable_label(
            false,
            RichText::new(short_name(&card.folder.name, 20))
                .size(17.0)
                .strong()
                .color(theme::primary_text()),
        );
        let title = title.on_hover_text(&card.folder.name);
        content.add_space(4.0);
        content.horizontal(|ui| {
            ui.label(
                RichText::new(theme::label_name(card.label))
                    .size(11.0)
                    .color(color),
            );
            ui.label(
                RichText::new(format!("{} / 16", card.items.len()))
                    .size(11.0)
                    .color(theme::muted_text()),
            );
        });
        content.add_space(8.0);
        if content.small_button("Открыть папку").clicked() {
            self.select_folder(&card.folder);
        }

        if response.clicked() || title.clicked() {
            self.select_folder(&card.folder);
        }
        ui.add_space(16.0);
    }

    fn render_new_folder_card(&mut self, ui: &mut egui::Ui) {
        let (rect, response) = ui.allocate_exact_size(
            egui::vec2(FOLDER_CARD_SIZE, FOLDER_CARD_SIZE),
            Sense::click(),
        );
        ui.painter().rect_filled(
            rect,
            18.0,
            Color32::from_rgba_unmultiplied(23, 27, 41, 150),
        );
        ui.painter().rect_stroke(
            rect,
            18.0,
            Stroke::new(1.0_f32, theme::border_color()),
        );

        let center = rect.center();
        ui.painter().text(
            egui::pos2(center.x, center.y - 22.0),
            Align2::CENTER_CENTER,
            "+",
            FontId::proportional(38.0),
            theme::accent(),
        );
        ui.painter().text(
            egui::pos2(center.x, center.y + 24.0),
            Align2::CENTER_CENTER,
            "Новая папка",
            FontId::proportional(15.0),
            theme::primary_text(),
        );

        if response.clicked() {
            self.open_new_folder_dialog();
        }
        ui.add_space(16.0);
    }

    fn render_no_results(&self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(18.0)
            .inner_margin(28.0)
            .show(ui, |ui| {
                ui.vertical_centered(|ui| {
                    ui.add_space(36.0);
                    ui.label(
                        RichText::new("Ничего не найдено")
                            .size(21.0)
                            .strong()
                            .color(theme::primary_text()),
                    );
                    ui.add_space(8.0);
                    ui.label(
                        RichText::new("Попробуйте другое название или очистите поиск.")
                            .size(12.0)
                            .color(theme::muted_text()),
                    );
                    ui.add_space(20.0);
                });
            });
    }

    fn render_folder(&mut self, ui: &mut egui::Ui) {
        let eased = 1.0 - (1.0 - self.panel_animation.clamp(0.0, 1.0)).powi(3);
        egui::Frame::none()
            .fill(theme::liquid_glass_fill(eased))
            .stroke(Stroke::new(1.0_f32, theme::liquid_glass_border(eased)))
            .rounding(18.0 + 14.0 * eased)
            .inner_margin(12.0 + 12.0 * (1.0 - eased))
            .show(ui, |ui| {
                ui.set_opacity(eased);
                self.render_folder_content(ui);
            });
    }

    fn render_folder_content(&mut self, ui: &mut egui::Ui) {
        let Some(card) = self.selected_card().cloned() else {
            self.back_to_desktop();
            return;
        };

        ui.horizontal(|ui| {
            if ui
                .button("←")
                .on_hover_text("Вернуться на рабочий стол")
                .clicked()
            {
                self.back_to_desktop();
            }
            ui.label(
                RichText::new(&card.folder.name)
                    .size(25.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.label(
                RichText::new(format!("  {}/16", card.items.len()))
                    .size(14.0)
                    .strong()
                    .color(theme::label_color(card.label)),
            );
        });
        ui.add_space(6.0);

        ui.horizontal(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut self.rename_input).desired_width(210.0),
            );
            if ui.button("Сохранить").clicked() {
                self.rename_selected();
            }
            if ui.button("+ Добавить").clicked() {
                self.add_items();
            }
            if ui.button("Проводник").clicked() {
                self.open_folder_external();
            }
        });
        ui.add_space(6.0);

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Метка")
                    .size(11.0)
                    .strong()
                    .color(theme::muted_text()),
            );
            for label in FolderLabel::ALL {
                let selected = card.label == label;
                let response = ui.selectable_label(
                    selected,
                    RichText::new(theme::label_name(label))
                        .size(11.0)
                        .color(theme::label_color(label)),
                );
                if response.clicked() {
                    self.set_label(label);
                }
            }
        });
        ui.add_space(10.0);

        egui::ScrollArea::vertical()
            .id_source("folder_items_grid")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                egui::Grid::new("four_by_four_grid")
                    .num_columns(4)
                    .spacing([12.0, 12.0])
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
            .rounding(14.0)
            .inner_margin(10.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                ui.vertical(|ui| {
                    let (rect, _) = ui.allocate_exact_size(egui::vec2(38.0, 38.0), Sense::hover());
                    ui.painter().rect_filled(rect, 10.0, color);
                    ui.painter().text(
                        rect.center(),
                        Align2::CENTER_CENTER,
                        initial(&item.name),
                        FontId::proportional(17.0),
                        Color32::WHITE,
                    );
                    ui.add_space(7.0);
                    ui.label(
                        RichText::new(short_name(&item.name, 14))
                            .size(12.0)
                            .strong()
                            .color(theme::primary_text()),
                    );
                    ui.add_space(7.0);
                    ui.horizontal(|ui| {
                        if ui.small_button("Открыть").clicked() {
                            self.open_item(item);
                        }
                        if ui
                            .small_button("×")
                            .on_hover_text("Убрать ярлык, исходник останется")
                            .clicked()
                        {
                            self.remove_item(item);
                        }
                    });
                });
            });
    }

    fn render_empty_item_slot(&mut self, ui: &mut egui::Ui) {
        egui::Frame::none()
            .fill(Color32::from_rgba_unmultiplied(19, 23, 35, 180))
            .stroke(Stroke::new(1.0_f32, theme::border_color()))
            .rounding(14.0)
            .inner_margin(10.0)
            .show(ui, |ui| {
                ui.set_width(ITEM_TILE_WIDTH);
                ui.vertical_centered(|ui| {
                    ui.add_space(22.0);
                    if ui.button("+").clicked() {
                        self.add_items();
                    }
                    ui.add_space(5.0);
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

        egui::Area::new(egui::Id::new("widget_notice"))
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

    fn render_dialogs(&mut self, ctx: &egui::Context) {
        if self.show_new_folder {
            let mut open = self.show_new_folder;
            egui::Window::new("Новая папка")
                .collapsible(false)
                .resizable(false)
                .anchor(egui::Align2::CENTER_CENTER, [0.0, 0.0])
                .open(&mut open)
                .show(ctx, |ui| {
                    ui.label("Название папки на рабочем столе:");
                    ui.add(
                        egui::TextEdit::singleline(&mut self.new_folder_name)
                            .desired_width(260.0),
                    );
                    ui.add_space(8.0);
                    ui.horizontal(|ui| {
                        if ui.button("Создать").clicked() {
                            self.create_folder();
                        }
                        if ui.button("Отмена").clicked() {
                            self.show_new_folder = false;
                        }
                    });
                });
            if !open {
                self.show_new_folder = false;
            }
        }

        if self.show_settings {
            let mut open = self.show_settings;
            egui::Window::new("Каталог рабочего стола")
                .collapsible(false)
                .resizable(false)
                .anchor(egui::Align2::CENTER_CENTER, [0.0, 0.0])
                .open(&mut open)
                .show(ctx, |ui| {
                    ui.label("В этом каталоге виджет создаёт ваши папки:");
                    ui.add(
                        egui::TextEdit::singleline(&mut self.root_input).desired_width(360.0),
                    );
                    ui.add_space(8.0);
                    ui.horizontal(|ui| {
                        if ui.button("Выбрать каталог").clicked() {
                            self.choose_root();
                        }
                        if ui.button("Применить").clicked() {
                            self.apply_root();
                        }
                        if ui.button("Отмена").clicked() {
                            self.show_settings = false;
                        }
                    });
                });
            if !open {
                self.show_settings = false;
            }
        }
    }
}

fn render_mini_grid(ui: &mut egui::Ui, card: &FolderCard) {
    let color = theme::label_color(card.label);
    for row in 0..4 {
        ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing = egui::vec2(5.0, 5.0);
            for column in 0..4 {
                let index = row * 4 + column;
                let (rect, _) = ui.allocate_exact_size(egui::vec2(26.0, 26.0), Sense::hover());
                if let Some(item) = card.items.get(index) {
                    ui.painter().rect_filled(rect, 7.0, color);
                    ui.painter().text(
                        rect.center(),
                        Align2::CENTER_CENTER,
                        initial(&item.name),
                        FontId::proportional(11.0),
                        Color32::WHITE,
                    );
                } else {
                    ui.painter().rect_filled(
                        rect,
                        7.0,
                        Color32::from_rgb(35, 40, 58),
                    );
                }
            }
        });
        if row < 3 {
            ui.add_space(5.0);
        }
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
