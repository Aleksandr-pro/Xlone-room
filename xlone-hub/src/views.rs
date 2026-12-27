use crate::{
    app::{FolderCard, HubApp, NoticeKind, View},
    folder::{FolderItem, FolderLabel, MAX_ITEMS},
    theme,
};
use eframe::egui::{self, Align2, Color32, FontId, RichText, Sense, Stroke};

const SIDEBAR_WIDTH: f32 = 280.0;
const FOLDER_CARD_SIZE: f32 = 240.0;
const ITEM_TILE_WIDTH: f32 = 112.0;

impl eframe::App for HubApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        theme::apply_style(ctx);

        egui::TopBottomPanel::top("header").show(ctx, |ui| {
            self.render_header(ui);
        });
        egui::TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.add_space(8.0);
            self.render_status(ui);
            ui.add_space(8.0);
        });
        egui::SidePanel::left("sidebar")
            .default_width(SIDEBAR_WIDTH)
            .min_width(245.0)
            .max_width(340.0)
            .show(ctx, |ui| {
                self.render_sidebar(ui);
            });
        egui::CentralPanel::default().show(ctx, |ui| {
            match self.view {
                View::Desktop => self.render_desktop(ui),
                View::Folder => self.render_folder(ui),
            }
        });
    }
}

impl HubApp {
    fn render_header(&self, ui: &mut egui::Ui) {
        ui.add_space(16.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("xlone")
                    .size(26.0)
                    .strong()
                    .color(theme::accent()),
            );
            ui.label(
                RichText::new("HUB")
                    .size(26.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.separator();
            ui.label(
                RichText::new("DESKTOP FOLDERS")
                    .size(11.0)
                    .color(theme::muted_text()),
            );
        });
        ui.add_space(4.0);
        ui.horizontal(|ui| {
            ui.add_space(2.0);
            ui.label(
                RichText::new("Папки как на телефоне. Порядок и цвет — по-твоему.")
                    .size(12.0)
                    .color(theme::muted_text()),
            );
        });
        ui.add_space(14.0);
    }

    fn render_sidebar(&mut self, ui: &mut egui::Ui) {
        egui::ScrollArea::vertical()
            .id_source("sidebar_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                ui.add_space(18.0);
                ui.label(section_label("КАТАЛОГ РАБОЧЕГО СТОЛА"));
                ui.add_space(8.0);
                let width = ui.available_width();
                ui.add(
                    egui::TextEdit::singleline(&mut self.root_input)
                        .desired_width(width)
                        .hint_text("C:\\Users\\...\\Desktop"),
                );
                ui.add_space(8.0);
                if ui.button("Выбрать каталог").clicked() {
                    self.choose_root();
                }
                if ui.button("Применить каталог").clicked() {
                    self.apply_root();
                }

                ui.add_space(20.0);
                ui.separator();
                ui.add_space(18.0);
                ui.label(section_label("НОВАЯ ПАПКА"));
                ui.add_space(8.0);
                ui.add(
                    egui::TextEdit::singleline(&mut self.new_folder_name)
                        .desired_width(width)
                        .hint_text("Например, Игры"),
                );
                ui.add_space(8.0);
                if ui
                    .add(
                        egui::Button::new("+  Создать папку")
                            .fill(theme::accent())
                            .stroke(Stroke::new(0.0, Color32::TRANSPARENT)),
                    )
                    .clicked()
                {
                    self.create_folder();
                }

                ui.add_space(20.0);
                ui.separator();
                ui.add_space(16.0);
                match self.view {
                    View::Desktop => {
                        ui.label(
                            RichText::new(
                                "Создай папку, затем добавь в неё программы и файлы. Внутри будет сетка 4 × 4.",
                            )
                            .size(11.0)
                            .color(theme::muted_text()),
                        );
                    }
                    View::Folder => {
                        ui.label(section_label("ОТКРЫТА ПАПКА"));
                        ui.add_space(8.0);
                        if ui.button("+ Добавить программы и файлы").clicked() {
                            self.add_items();
                        }
                        ui.add_space(8.0);
                        if ui.button("Открыть в Проводнике").clicked() {
                            self.open_folder_external();
                        }
                        ui.add_space(8.0);
                        if ui.button("← На рабочий стол").clicked() {
                            self.back_to_desktop();
                        }
                    }
                }
                ui.add_space(18.0);
            });
    }

    fn render_desktop(&mut self, ui: &mut egui::Ui) {
        ui.add_space(24.0);
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Рабочий стол")
                    .size(29.0)
                    .strong()
                    .color(theme::primary_text()),
            );
            ui.label(
                RichText::new(format!("  {}", self.folders.len()))
                    .size(15.0)
                    .strong()
                    .color(theme::accent()),
            );
        });
        ui.add_space(6.0);
        ui.label(
            RichText::new("Квадратные папки со скруглениями · внутри до 16 объектов")
                .size(13.0)
                .color(theme::muted_text()),
        );
        ui.add_space(18.0);

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("ПОИСК")
                    .size(10.0)
                    .strong()
                    .color(theme::muted_text()),
            );
            ui.add(
                egui::TextEdit::singleline(&mut self.search_input)
                    .hint_text("Найти папку...")
                    .desired_width(280.0),
            );
        });
        ui.add_space(20.0);

        let query = self.search_input.trim().to_lowercase();
        let cards: Vec<FolderCard> = self
            .folders
            .iter()
            .filter(|card| card.folder.name.to_lowercase().contains(&query))
            .cloned()
            .collect();

        if cards.is_empty() {
            self.render_empty_desktop(ui, query.is_empty());
        } else {
            egui::ScrollArea::vertical()
                .id_source("desktop_folders")
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    ui.horizontal_wrapped(|ui| {
                        for card in &cards {
                            self.render_folder_card(ui, card);
                        }
                    });
                });
        }
    }

    fn render_folder_card(&mut self, ui: &mut egui::Ui, card: &FolderCard) {
        let color = theme::label_color(card.label);
        let (rect, response) = ui.allocate_exact_size(
            egui::vec2(FOLDER_CARD_SIZE, FOLDER_CARD_SIZE),
            Sense::click(),
        );

        // Allocate the card itself so its width and height stay equal even
        // when a folder name is long.
        ui.painter()
            .rect_filled(rect, 18.0, theme::panel_fill());
        ui.painter()
            .rect_stroke(rect, 18.0, Stroke::new(1.5, color));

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

    fn render_empty_desktop(&self, ui: &mut egui::Ui, no_folders: bool) {
        let mut frame = egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0, theme::border_color()))
            .rounding(18.0)
            .inner_margin(28.0);
        frame.show(ui, |ui| {
            ui.vertical_centered(|ui| {
                ui.add_space(52.0);
                ui.label(
                    RichText::new(if no_folders { "✦" } else { "⌕" })
                        .size(42.0)
                        .color(theme::accent()),
                );
                ui.add_space(16.0);
                ui.label(
                    RichText::new(if no_folders {
                        "Здесь появятся твои папки"
                    } else {
                        "Ничего не найдено"
                    })
                    .size(22.0)
                    .strong()
                    .color(theme::primary_text()),
                );
                ui.add_space(8.0);
                ui.label(
                    RichText::new(if no_folders {
                        "Создай первую папку слева — внутри будет место для 16 объектов."
                    } else {
                        "Попробуй другое название или очисть поиск."
                    })
                    .size(12.0)
                    .color(theme::muted_text()),
                );
                ui.add_space(24.0);
            });
        });
    }

    fn render_folder(&mut self, ui: &mut egui::Ui) {
        let Some(card) = self.selected_card().cloned() else {
            self.back_to_desktop();
            return;
        };

        ui.add_space(20.0);
        ui.horizontal(|ui| {
            if ui.button("← На рабочий стол").clicked() {
                self.back_to_desktop();
            }
            ui.label(
                RichText::new(&card.folder.name)
                    .size(27.0)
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
        ui.add_space(8.0);
        ui.label(
            RichText::new("Сетка 4 × 4 · исходники остаются на месте, внутри — только ярлыки.")
                .size(12.0)
                .color(theme::muted_text()),
        );
        ui.add_space(16.0);

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("ЦВЕТНАЯ МЕТКА")
                    .size(10.0)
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
        ui.add_space(12.0);

        ui.horizontal(|ui| {
            ui.add(
                egui::TextEdit::singleline(&mut self.rename_input).desired_width(260.0),
            );
            if ui.button("Сохранить название").clicked() {
                self.rename_selected();
            }
            if ui.button("Открыть в Проводнике").clicked() {
                self.open_folder_external();
            }
        });
        ui.add_space(14.0);
        if ui
            .add(
                egui::Button::new("+  Добавить программы и файлы")
                    .fill(theme::accent())
                    .stroke(Stroke::new(0.0, Color32::TRANSPARENT)),
            )
            .clicked()
        {
            self.add_items();
        }
        ui.add_space(18.0);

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
        let mut frame = egui::Frame::none()
            .fill(theme::panel_fill())
            .stroke(Stroke::new(1.0, theme::border_color()))
            .rounding(14.0)
            .inner_margin(10.0);
        frame.show(ui, |ui| {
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
        let mut frame = egui::Frame::none()
            .fill(Color32::from_rgb(19, 23, 35))
            .stroke(Stroke::new(1.0, theme::border_color()))
            .rounding(14.0)
            .inner_margin(10.0);
        frame.show(ui, |ui| {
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

    fn render_status(&self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.label(
                RichText::new(format!("Папок: {}", self.folders.len()))
                    .size(11.0)
                    .color(theme::muted_text()),
            );
            if let Some(notice) = &self.notice {
                ui.separator();
                let color = match notice.kind {
                    NoticeKind::Success => theme::success_text(),
                    NoticeKind::Error => theme::error_text(),
                    NoticeKind::Info => theme::muted_text(),
                };
                ui.label(
                    RichText::new(&notice.text)
                        .size(11.0)
                        .color(color),
                );
            }
        });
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

fn section_label(text: &str) -> RichText {
    RichText::new(text)
        .size(10.0)
        .strong()
        .color(theme::muted_text())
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
