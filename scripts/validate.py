"""Проверка базы знаний: уникальные id, допустимые значения, ссылки макроциклов на упражнения и комплексы,
единицы и оформление чисел, обязательные поля для каждого формата комплекса, порядок недель и дней.

Запуск: python scripts/validate.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

CATEGORIES = {"barbell", "weightlifting", "kettlebell", "bodyweight", "gymnastics", "core", "accessory", "cardio", "carry"}
SKILLS = {"basic", "technical", "advanced"}
FORMATS = {"for_time", "amrap", "emom", "ladder", "chipper", "max_set", "tabata", "rounds"}
DAYS = {"mon", "tue", "wed", "thu", "fri", "sat", "sun"}
EXERCISE_KEYS = {"id", "name", "name_en", "category", "equipment", "pattern", "skill", "cue"}
EXERCISE_OPTIONAL = {"alt", "video"}
# Совпадает с EQUIP в app.js: неизвестный ключ в приложении покажется как есть, латиницей.
EQUIPMENT = {
    "ab-wheel", "airbike", "barbell", "bench", "box", "cable", "dip-bars", "dumbbell", "jump-rope", "kettlebell",
    "kettlebell-pair", "machine", "pull-up-bar", "rack", "rings", "rower", "sled", "treadmill", "wall",
}
# Паттерны из VOL_GROUPS в app.js плюс те, что в объём недели не входят.
PATTERNS = {
    "squat", "squat-push", "lunge", "hinge", "hinge-pull", "knee-flexion", "push-horizontal", "push-vertical",
    "push-legs", "pull-horizontal", "pull-vertical", "pull-push", "elbow-flexion", "shoulder-abduction", "core",
    "core-flexion", "carry", "olympic", "full-body", "jump", "cardio",
}
# Форматы, где без общей схемы у каждого движения должно быть число повторов.
NEEDS_REPS = {"for_time", "rounds", "chipper", "amrap", "emom", "max_set"}
COMPLEX_KEYS = {"id", "name", "aliases", "format", "scheme", "rounds", "time_cap_min", "movements", "notes", "source"}
MOVEMENT_KEYS = {"exercise", "reps", "load", "note"}
ITEM_KEYS = {"exercise", "complex", "name", "dose", "load", "note", "rpe", "pace", "steps"}
BLOCK_KEYS = {"title", "items", "optional"}
DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

errors: list[str] = []


def err(where: str, msg: str) -> None:
    errors.append(f"{where}: {msg}")


def read(path: Path) -> Any:
    with path.open(encoding="utf-8") as f:
        return json.load(f)


def check_text(where: str, text: Any) -> None:
    """Единое оформление чисел: кг по-русски, десятичная запятая, диапазоны через короткое тире."""
    if not isinstance(text, str):
        return
    if re.search(r"\d\s*kg\b", text, re.I):
        err(where, f"«kg» вместо «кг»: {text!r}")
    if re.search(r"\d\.\d", text):
        err(where, f"десятичная точка вместо запятой: {text!r}")
    if re.search(r"\d\s*кг", text) and not re.search(r"\d кг", text):
        err(where, f"между числом и «кг» нужен пробел: {text!r}")
    if re.search(r"[×x]\s*\d+-\d", text):
        err(where, f"диапазон повторов через дефис, нужно «–»: {text!r}")
    if text != text.strip() or "  " in text:
        err(where, f"лишние пробелы: {text!r}")


def unique_ids(items: list[dict[str, Any]], where: str) -> set[str]:
    seen: set[str] = set()
    for item in items:
        i = item.get("id")
        if not isinstance(i, str) or not i:
            err(where, f"нет id: {item}")
        elif i in seen:
            err(where, f"дубликат id {i!r}")
        else:
            seen.add(i)
    return seen


def check_exercises(items: list[dict[str, Any]]) -> set[str]:
    ids = unique_ids(items, "exercises")
    for e in items:
        where = f"exercises/{e.get('id')}"
        missing = EXERCISE_KEYS - e.keys()
        if missing:
            err(where, f"нет полей {sorted(missing)}")
        if e.get("category") not in CATEGORIES:
            err(where, f"неизвестная category {e.get('category')!r}")
        if e.get("skill") not in SKILLS:
            err(where, f"неизвестный skill {e.get('skill')!r}")
        extra = e.keys() - EXERCISE_KEYS - EXERCISE_OPTIONAL
        if extra:
            err(where, f"лишние поля {sorted(extra)}")
        if e.get("pattern") not in PATTERNS:
            err(where, f"неизвестный pattern {e.get('pattern')!r}")
        equipment = e.get("equipment")
        if not isinstance(equipment, list):
            err(where, "equipment должен быть списком")
        else:
            for q in equipment:
                if q not in EQUIPMENT:
                    err(where, f"неизвестное оборудование {q!r}")
        for key in ("name", "name_en", "cue"):
            if not isinstance(e.get(key), str) or not e[key].strip():
                err(where, f"пустое поле {key}")
            check_text(f"{where}.{key}", e.get(key))
        video = e.get("video")
        if video is not None and not (
            isinstance(video, dict)
            and video.keys() == {"url", "title", "by"}
            and all(isinstance(x, str) and x for x in video.values())
            and video["url"].startswith("https://")
        ):
            err(where, "video: нужны url (https), title и by")
    names = [e.get("name") for e in items]
    for n in {n for n in names if names.count(n) > 1}:
        err("exercises", f"одинаковое название у разных упражнений: {n!r}")
    for e in items:
        alt = e.get("alt")
        if alt is None:
            continue
        where = f"exercises/{e.get('id')}"
        if not isinstance(alt, list) or not alt:
            err(where, "alt должен быть непустым списком id")
            continue
        for a in alt:
            if a == e.get("id"):
                err(where, "alt ссылается на само упражнение")
            elif a not in ids:
                err(where, f"alt: неизвестное упражнение {a!r}")
        if len(alt) != len(set(alt)):
            err(where, "alt: повтор")
    return ids


def check_complexes(items: list[dict[str, Any]], ex_ids: set[str]) -> set[str]:
    ids = unique_ids(items, "complexes")
    for c in items:
        where = f"complexes/{c.get('id')}"
        if not c.get("name"):
            err(where, "нет name")
        fmt = c.get("format")
        if fmt not in FORMATS:
            err(where, f"неизвестный format {fmt!r}")
        extra = c.keys() - COMPLEX_KEYS
        if extra:
            err(where, f"лишние поля {sorted(extra)}")
        if fmt == "rounds" and not (isinstance(c.get("rounds"), int) and c["rounds"] > 0):
            err(where, "у формата rounds нужно целое rounds > 0")
        if fmt == "amrap" and not c.get("time_cap_min"):
            err(where, "у AMRAP нужно time_cap_min")
        cap = c.get("time_cap_min")
        if cap is not None and not (isinstance(cap, (int, float)) and cap > 0):
            err(where, f"time_cap_min должен быть числом > 0: {cap!r}")
        aliases = c.get("aliases")
        if aliases is not None and not (isinstance(aliases, list) and all(isinstance(a, str) and a for a in aliases)):
            err(where, "aliases должен быть списком строк")
        check_text(f"{where}.notes", c.get("notes"))
        movements = c.get("movements")
        if not movements:
            err(where, "пустой список movements")
            continue
        for m in movements:
            if m.get("exercise") not in ex_ids:
                err(where, f"неизвестное упражнение {m.get('exercise')!r}")
            extra = m.keys() - MOVEMENT_KEYS
            if extra:
                err(where, f"лишние поля движения {sorted(extra)}")
            if fmt in NEEDS_REPS and not c.get("scheme") and "reps" not in m:
                err(where, f"у {m.get('exercise')!r} нет reps, а общей схемы нет")
            for key in ("reps", "load", "note"):
                check_text(f"{where}/{m.get('exercise')}.{key}", m.get(key))
        src = c.get("source")
        if src is not None and not (isinstance(src, dict) and src.get("url")):
            err(where, "source должен содержать url")
    return ids


def check_macrocycle(path: Path, entry: dict[str, Any], ex_ids: set[str], cx_ids: set[str]) -> None:
    mc = read(path)
    where = f"macrocycles/{path.name}"
    for key in ("id", "title", "weeks"):
        if key not in mc:
            err(where, f"нет поля {key!r}")
    if mc.get("id") != entry.get("id"):
        err(where, f"id {mc.get('id')!r} не совпадает с индексом {entry.get('id')!r}")
    if mc.get("title") != entry.get("title"):
        err(where, "title не совпадает с индексом")
    for p in mc.get("principles", []):
        if not (p.get("title") and p.get("text")):
            err(where, f"у принципа нужны title и text: {p}")
        check_text(f"{where} принцип {p.get('title')!r}", p.get("text"))
    weeks = [w.get("n") for w in mc.get("weeks", [])]
    if len(weeks) != len(set(weeks)):
        err(where, "номера недель повторяются")
    if weeks and weeks != list(range(weeks[0], weeks[0] + len(weeks))):
        err(where, f"недели идут не подряд: {weeks}")
    holidays = mc.get("holidays")
    if holidays is not None:
        known = {f"{w.get('n')}/{d.get('day')}" for w in mc.get("weeks", []) for d in w.get("days", [])}
        for key in (holidays.get("moves") or {}).keys() - known:
            err(where, f"holidays: нет тренировки {key!r}")
    for w in mc.get("weeks", []):
        ww = f"{where} W{w.get('n')}"
        for key in ("label", "focus"):
            if not w.get(key):
                err(ww, f"нет {key}")
        days = [d.get("day") for d in w.get("days", [])]
        if not days:
            err(ww, "нет дней")
        if len(days) != len(set(days)):
            err(ww, "дни повторяются")
        elif all(d in DAYS for d in days) and days != sorted(days, key=DAY_ORDER.index):
            err(ww, f"дни не по порядку: {days}")
        for d in w.get("days", []):
            dw = f"{where} W{w.get('n')}/{d.get('day')}"
            if d.get("day") not in DAYS:
                err(dw, f"неизвестный день {d.get('day')!r}")
            if not d.get("title"):
                err(dw, "нет title")
            if not d.get("blocks"):
                err(dw, "нет блоков")
            for b in d.get("blocks", []):
                if not b.get("title"):
                    err(dw, "блок без title")
                if not b.get("items"):
                    err(dw, f"пустой блок {b.get('title')!r}")
                extra = b.keys() - BLOCK_KEYS
                if extra:
                    err(dw, f"лишние поля блока {sorted(extra)}")
                for i in b.get("items", []):
                    extra = i.keys() - ITEM_KEYS
                    if extra:
                        err(dw, f"лишние поля пункта {sorted(extra)}: {i}")
                    rpe = i.get("rpe")
                    if rpe is not None and not (isinstance(rpe, (int, float)) and 5 <= rpe <= 10):
                        err(dw, f"rpe должен быть числом от 5 до 10: {i}")
                    steps = i.get("steps")
                    if steps is not None and not (isinstance(steps, list) and steps and all(isinstance(s, str) and s for s in steps)):
                        err(dw, f"steps должен быть непустым списком строк: {i}")
                    for key in ("dose", "load", "note", "pace"):
                        check_text(f"{dw}.{key}", i.get(key))
                    kinds = [k for k in ("exercise", "complex", "name") if k in i]
                    if len(kinds) != 1:
                        err(dw, f"у пункта должно быть ровно одно из exercise/complex/name: {i}")
                    if "exercise" in i and i["exercise"] not in ex_ids:
                        err(dw, f"неизвестное упражнение {i['exercise']!r}")
                    if "complex" in i and i["complex"] not in cx_ids:
                        err(dw, f"неизвестный комплекс {i['complex']!r}")
                    if not i.get("dose"):
                        err(dw, f"нет dose: {i}")


def main() -> int:
    ex_ids = check_exercises(read(DATA / "exercises.json"))
    cx_ids = check_complexes(read(DATA / "complexes.json"), ex_ids)
    index = read(DATA / "macrocycles" / "index.json")
    listed = set()
    for entry in index:
        path = DATA / "macrocycles" / entry["file"]
        listed.add(path.name)
        if not path.exists():
            err("macrocycles/index.json", f"файл {entry['file']} не найден")
            continue
        check_macrocycle(path, entry, ex_ids, cx_ids)
    for path in (DATA / "macrocycles").glob("*.json"):
        if path.name != "index.json" and path.name not in listed:
            err("macrocycles/index.json", f"{path.name} не указан в индексе")

    if errors:
        print("\n".join(errors))
        print(f"\nОшибок: {len(errors)}")
        return 1
    print(f"OK: {len(ex_ids)} упражнений, {len(cx_ids)} комплексов, {len(index)} макроциклов")
    return 0


if __name__ == "__main__":
    sys.exit(main())
