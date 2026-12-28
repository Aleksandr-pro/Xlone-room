//! Каталог географических объектов для контурных карт.
//!
//! Принцип: объектов мало. Только то, что ученик обязан знать по программе
//! 7–10 классов. Всё остальное он добавляет сам через легенду и подписи.
//! tier = 1 — обязательный минимум, tier = 2 — дополнительный.

use crate::json::{arr, n, obj, s, strs, Value};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum MapKind {
    Kazakhstan,
    World,
}

impl MapKind {
    pub fn code(self) -> &'static str {
        match self {
            MapKind::Kazakhstan => "kz",
            MapKind::World => "world",
        }
    }

    pub fn title(self) -> &'static str {
        match self {
            MapKind::Kazakhstan => "Казахстан",
            MapKind::World => "Мир",
        }
    }

    pub fn from_code(code: &str) -> Option<MapKind> {
        match code {
            "kz" => Some(MapKind::Kazakhstan),
            "world" => Some(MapKind::World),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct GeoObject {
    pub key: &'static str,
    pub title: &'static str,
    pub kind: &'static str,
    pub group: &'static str,
    pub lon: f32,
    pub lat: f32,
    pub tier: u8,
}

macro_rules! geo {
    ($key:expr, $title:expr, $kind:expr, $group:expr, $lon:expr, $lat:expr, $tier:expr) => {
        GeoObject { key: $key, title: $title, kind: $kind, group: $group, lon: $lon, lat: $lat, tier: $tier }
    };
}

const KZ: &[GeoObject] = &[
    // Рельеф
    geo!("european_plain", "Восточно-Европейская равнина", "relief", "Рельеф", 50.5, 51.2, 1),
    geo!("west_siberian_plain", "Западно-Сибирская равнина", "relief", "Рельеф", 76.5, 55.4, 1),
    geo!("turan_lowland", "Туранская низменность", "relief", "Рельеф", 63.0, 43.6, 1),
    geo!("saryarka", "Казахский мелкосопочник (Сарыарка)", "relief", "Рельеф", 71.5, 48.6, 1),
    geo!("mugodzhary", "Мугоджары", "relief", "Рельеф", 58.6, 49.2, 1),
    geo!("ustyurt", "плато Устюрт", "relief", "Рельеф", 55.8, 43.0, 2),
    geo!("betpak_dala", "Бетпак-Дала", "relief", "Рельеф", 69.0, 45.4, 2),
    geo!("altai", "Алтай", "relief", "Рельеф", 86.4, 49.2, 1),
    geo!("saur_tarbagatay", "Саур-Тарбагатай", "relief", "Рельеф", 83.3, 47.6, 2),
    geo!("zhetysu_alatau", "Жетысуский Алатау", "relief", "Рельеф", 79.0, 45.1, 1),
    geo!("tien_shan", "Тянь-Шань", "relief", "Рельеф", 78.5, 42.9, 1),
    geo!("karatau", "хребет Каратау", "relief", "Рельеф", 69.8, 43.6, 2),
    // Реки
    geo!("ertis", "Ертис (Иртыш)", "river", "Реки", 81.5, 49.8, 1),
    geo!("esil", "Есиль (Ишим)", "river", "Реки", 68.5, 51.7, 1),
    geo!("tobyl", "Тобыл", "river", "Реки", 63.5, 53.0, 2),
    geo!("zhaiyk", "Жайык (Урал)", "river", "Реки", 51.6, 51.1, 1),
    geo!("syrdarya", "Сырдарья", "river", "Реки", 63.5, 44.4, 1),
    geo!("ile", "Иле", "river", "Реки", 77.6, 44.6, 1),
    geo!("karatal", "Каратал", "river", "Реки", 78.6, 45.2, 2),
    geo!("shu", "Шу", "river", "Реки", 73.0, 44.0, 2),
    geo!("talas", "Талас", "river", "Реки", 71.4, 43.2, 2),
    geo!("sarysu", "Сарысу", "river", "Реки", 69.0, 46.6, 2),
    geo!("nura", "Нура", "river", "Реки", 71.6, 49.6, 2),
    // Озёра и моря
    geo!("caspian", "Каспийское море", "lake", "Озёра и моря", 50.8, 41.8, 1),
    geo!("aral", "Аральское море", "lake", "Озёра и моря", 59.6, 45.0, 1),
    geo!("balkhash", "озеро Балхаш", "lake", "Озёра и моря", 74.5, 46.3, 1),
    geo!("zaisan", "озеро Зайсан", "lake", "Озёра и моря", 84.0, 48.0, 1),
    geo!("alakol", "озеро Алаколь", "lake", "Озёра и моря", 81.7, 46.0, 2),
    geo!("tengiz", "озеро Тенгиз", "lake", "Озёра и моря", 68.9, 50.4, 2),
    geo!("markakol", "озеро Маркаколь", "lake", "Озёра и моря", 85.7, 48.7, 2),
    // Города
    geo!("astana", "Астана", "city", "Города", 71.43, 51.13, 1),
    geo!("almaty", "Алматы", "city", "Города", 76.89, 43.24, 1),
    geo!("shymkent", "Шымкент", "city", "Города", 69.59, 42.32, 1),
    geo!("karaganda", "Караганда", "city", "Города", 73.10, 49.80, 2),
    geo!("aktobe", "Актобе", "city", "Города", 57.17, 50.28, 2),
    geo!("atyrau", "Атырау", "city", "Города", 51.92, 47.10, 2),
    geo!("oral", "Уральск", "city", "Города", 51.37, 51.20, 2),
    geo!("kostanay", "Костанай", "city", "Города", 63.62, 53.21, 2),
    geo!("petropavl", "Петропавловск", "city", "Города", 69.15, 54.87, 2),
    geo!("pavlodar", "Павлодар", "city", "Города", 76.95, 52.29, 2),
    geo!("semey", "Семей", "city", "Города", 80.23, 50.41, 2),
    geo!("kyzylorda", "Кызылорда", "city", "Города", 65.51, 44.85, 2),
    geo!("taraz", "Тараз", "city", "Города", 71.37, 42.90, 2),
    geo!("oskemen", "Усть-Каменогорск", "city", "Города", 82.61, 49.95, 2),
    geo!("taldykorgan", "Талдыкорган", "city", "Города", 78.40, 45.02, 2),
    geo!("zhezkazgan", "Жезказган", "city", "Города", 67.71, 47.78, 2),
    geo!("turkestan", "Туркестан", "city", "Города", 68.25, 43.30, 2),
    geo!("kokshetau", "Кокшетау", "city", "Города", 69.39, 53.28, 2),
    geo!("aktau", "Актау", "city", "Города", 51.17, 43.65, 2),
];

const WORLD: &[GeoObject] = &[
    // Материки
    geo!("africa", "Африка", "continent", "Материки", 20.0, 3.0, 1),
    geo!("eurasia", "Евразия", "continent", "Материки", 90.0, 50.0, 1),
    geo!("north_america", "Северная Америка", "continent", "Материки", -100.0, 45.0, 1),
    geo!("south_america", "Южная Америка", "continent", "Материки", -60.0, -15.0, 1),
    geo!("australia", "Австралия", "continent", "Материки", 134.0, -25.0, 1),
    geo!("antarctica", "Антарктида", "continent", "Материки", 0.0, -78.0, 1),
    // Океаны
    geo!("pacific", "Тихий океан", "ocean", "Океаны", -150.0, 0.0, 1),
    geo!("atlantic", "Атлантический океан", "ocean", "Океаны", -30.0, 20.0, 1),
    geo!("indian", "Индийский океан", "ocean", "Океаны", 80.0, -20.0, 1),
    geo!("arctic", "Северный Ледовитый океан", "ocean", "Океаны", 0.0, 82.0, 1),
    geo!("southern", "Южный океан", "ocean", "Океаны", -60.0, -55.0, 2),
    // Реки
    geo!("nile", "Нил", "river", "Реки", 32.0, 22.0, 1),
    geo!("amazon", "Амазонка", "river", "Реки", -60.0, -3.0, 1),
    geo!("yangtze", "Янцзы", "river", "Реки", 112.0, 30.0, 2),
    geo!("mississippi", "Миссисипи", "river", "Реки", -90.0, 35.0, 2),
    geo!("ob", "Обь", "river", "Реки", 75.0, 60.0, 2),
    geo!("yenisei", "Енисей", "river", "Реки", 92.0, 60.0, 2),
    geo!("lena", "Лена", "river", "Реки", 125.0, 65.0, 2),
    geo!("amur", "Амур", "river", "Реки", 130.0, 50.0, 2),
    geo!("congo", "Конго", "river", "Реки", 20.0, 0.0, 2),
    geo!("volga", "Волга", "river", "Реки", 46.0, 50.0, 2),
    geo!("indus", "Инд", "river", "Реки", 70.0, 28.0, 2),
    geo!("huanghe", "Хуанхэ", "river", "Реки", 108.0, 37.0, 2),
    // Горы
    geo!("himalayas", "Гималаи", "relief", "Горы", 85.0, 28.0, 1),
    geo!("andes", "Анды", "relief", "Горы", -70.0, -20.0, 1),
    geo!("cordillera", "Кордильеры", "relief", "Горы", -115.0, 45.0, 1),
    geo!("alps", "Альпы", "relief", "Горы", 10.0, 46.0, 2),
    geo!("ural", "Урал", "relief", "Горы", 60.0, 60.0, 2),
    geo!("caucasus", "Кавказ", "relief", "Горы", 44.0, 43.0, 2),
    geo!("tien_shan_world", "Тянь-Шань", "relief", "Горы", 78.0, 42.0, 2),
    geo!("appalachians", "Аппалачи", "relief", "Горы", -80.0, 38.0, 2),
    // Озёра
    geo!("caspian_world", "Каспийское море", "lake", "Озёра", 51.0, 42.0, 1),
    geo!("baikal", "Байкал", "lake", "Озёра", 108.0, 53.0, 1),
    geo!("victoria", "Виктория", "lake", "Озёра", 33.0, -1.0, 2),
    geo!("superior", "Верхнее", "lake", "Озёра", -87.0, 48.0, 2),
    geo!("tanganyika", "Танганьика", "lake", "Озёра", 30.0, -6.0, 2),
    // Пустыни и страны
    geo!("sahara", "Сахара", "desert", "Пустыни", 15.0, 23.0, 1),
    geo!("gobi", "Гоби", "desert", "Пустыни", 105.0, 42.0, 2),
    geo!("atacama", "Атакама", "desert", "Пустыни", -70.0, -24.0, 2),
    geo!("china", "Китай", "country", "Страны", 105.0, 35.0, 1),
    geo!("india", "Индия", "country", "Страны", 78.0, 22.0, 1),
    geo!("russia", "Россия", "country", "Страны", 100.0, 60.0, 1),
    geo!("usa", "США", "country", "Страны", -100.0, 40.0, 1),
    geo!("brazil", "Бразилия", "country", "Страны", -50.0, -10.0, 1),
    geo!("egypt", "Египет", "country", "Страны", 30.0, 27.0, 2),
];

pub fn objects(map: MapKind) -> &'static [GeoObject] {
    match map {
        MapKind::Kazakhstan => KZ,
        MapKind::World => WORLD,
    }
}

pub fn find(map: MapKind, key: &str) -> Option<&'static GeoObject> {
    objects(map).iter().find(|o| o.key == key)
}

/// Каталог для интерфейса: сгруппированный и с координатами в долях карты.
pub fn catalog_json(map: MapKind) -> Value {
    let mut groups: Vec<String> = Vec::new();
    for object in objects(map) {
        if !groups.iter().any(|g| g == object.group) {
            groups.push(object.group.to_string());
        }
    }
    let mut group_values = Vec::new();
    for group in groups {
        let items: Vec<Value> = objects(map)
            .iter()
            .filter(|o| o.group == group)
            .map(|o| {
                let (x, y) = map.project(o.lon, o.lat);
                obj(vec![
                    ("key", s(o.key)),
                    ("title", s(o.title)),
                    ("kind", s(o.kind)),
                    ("tier", n(o.tier)),
                    ("x", n(x as f64)),
                    ("y", n(y as f64)),
                ])
            })
            .collect();
        group_values.push(obj(vec![("title", s(group.as_str())), ("items", arr(items))]));
    }
    arr(group_values)
}

impl MapKind {
    /// Границы карты в градусах: (lon_min, lat_min, lon_max, lat_max).
    pub fn bounds(self) -> (f32, f32, f32, f32) {
        match self {
            MapKind::Kazakhstan => (46.0, 40.0, 88.0, 56.0),
            MapKind::World => (-180.0, -85.0, 180.0, 85.0),
        }
    }

    /// Соотношение сторон карты — интерфейс подгоняет рабочее поле под него.
    pub fn aspect(self) -> f32 {
        let (lon0, lat0, lon1, lat1) = self.bounds();
        (lon1 - lon0) / (lat1 - lat0)
    }

    /// Проекция в доли карты: x от 0 слева до 1 справа, y от 0 сверху до 1 снизу.
    pub fn project(self, lon: f32, lat: f32) -> (f32, f32) {
        let (lon0, lat0, lon1, lat1) = self.bounds();
        let x = ((lon - lon0) / (lon1 - lon0)).clamp(0.0, 1.0);
        let y = ((lat1 - lat) / (lat1 - lat0)).clamp(0.0, 1.0);
        (x, y)
    }
}

pub fn map_titles() -> Value {
    arr(vec![
        obj(vec![("code", s("kz")), ("title", s("Казахстан")), ("aspect", n(MapKind::Kazakhstan.aspect() as f64))]),
        obj(vec![("code", s("world")), ("title", s("Мир")), ("aspect", n(MapKind::World.aspect() as f64))]),
    ])
}

pub fn key_list_is_valid(map: MapKind, keys: &[String]) -> bool {
    keys.iter().all(|k| find(map, k).is_some())
}

pub fn titles_of(map: MapKind, keys: &[String]) -> Vec<String> {
    keys.iter().map(|k| find(map, k).map(|o| o.title.to_string()).unwrap_or_else(|| k.clone())).collect()
}

pub fn keys_json(keys: &[String]) -> Value {
    strs(keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_unique_per_map() {
        for map in [MapKind::Kazakhstan, MapKind::World] {
            let mut keys: Vec<&str> = objects(map).iter().map(|o| o.key).collect();
            let total = keys.len();
            keys.sort_unstable();
            keys.dedup();
            assert_eq!(keys.len(), total, "дубли ключей на карте {}", map.code());
        }
    }

    #[test]
    fn catalog_is_small_enough() {
        // Контурная карта не должна быть перегружена: не больше 60 объектов.
        assert!(objects(MapKind::Kazakhstan).len() <= 60);
        assert!(objects(MapKind::World).len() <= 60);
        assert!(objects(MapKind::Kazakhstan).iter().filter(|o| o.tier == 1).count() >= 8);
    }

    #[test]
    fn all_objects_inside_bounds() {
        for map in [MapKind::Kazakhstan, MapKind::World] {
            let (lon0, lat0, lon1, lat1) = map.bounds();
            for object in objects(map) {
                assert!(
                    object.lon >= lon0 && object.lon <= lon1 && object.lat >= lat0 && object.lat <= lat1,
                    "объект {} вне границ карты {}",
                    object.key,
                    map.code()
                );
            }
        }
    }

    #[test]
    fn projection_corners() {
        let map = MapKind::Kazakhstan;
        let (lon0, lat0, lon1, lat1) = map.bounds();
        assert_eq!(map.project(lon0, lat1), (0.0, 0.0));
        assert_eq!(map.project(lon1, lat0), (1.0, 1.0));
    }

    #[test]
    fn catalog_json_has_groups() {
        let value = catalog_json(MapKind::Kazakhstan);
        let groups = value.as_arr().unwrap();
        assert!(groups.len() >= 4);
        let first = &groups[0];
        assert!(first.str_of("title").is_some());
        assert!(!first.arr_of("items").is_empty());
    }

    #[test]
    fn validation_of_keys() {
        assert!(key_list_is_valid(MapKind::Kazakhstan, &["astana".to_string()]));
        assert!(!key_list_is_valid(MapKind::Kazakhstan, &["nile".to_string()]));
        assert!(!key_list_is_valid(MapKind::World, &["astana".to_string()]));
    }
}
