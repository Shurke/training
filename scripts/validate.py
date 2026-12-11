"""Проверка базы знаний: уникальные id, допустимые значения, ссылки макроциклов на упражнения и комплексы.

Запуск: python scripts/validate.py
"""

from __future__ import annotations

import json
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

errors: list[str] = []


def err(where: str, msg: str) -> None:
    errors.append(f"{where}: {msg}")


def read(path: Path) -> Any:
    with path.open(encoding="utf-8") as f:
        return json.load(f)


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
        if not isinstance(e.get("equipment"), list):
            err(where, "equipment должен быть списком")
    return ids


def check_complexes(items: list[dict[str, Any]], ex_ids: set[str]) -> set[str]:
    ids = unique_ids(items, "complexes")
    for c in items:
        where = f"complexes/{c.get('id')}"
        if not c.get("name"):
            err(where, "нет name")
        if c.get("format") not in FORMATS:
            err(where, f"неизвестный format {c.get('format')!r}")
        movements = c.get("movements")
        if not movements:
            err(where, "пустой список movements")
            continue
        for m in movements:
            if m.get("exercise") not in ex_ids:
                err(where, f"неизвестное упражнение {m.get('exercise')!r}")
        src = c.get("source")
        if src is not None and not (isinstance(src, dict) and src.get("url")):
            err(where, "source должен содержать url")
    return ids


def check_macrocycle(path: Path, ex_ids: set[str], cx_ids: set[str]) -> None:
    mc = read(path)
    where = f"macrocycles/{path.name}"
    for key in ("id", "title", "weeks"):
        if key not in mc:
            err(where, f"нет поля {key!r}")
    weeks = [w.get("n") for w in mc.get("weeks", [])]
    if len(weeks) != len(set(weeks)):
        err(where, "номера недель повторяются")
    for w in mc.get("weeks", []):
        for d in w.get("days", []):
            dw = f"{where} W{w.get('n')}/{d.get('day')}"
            if d.get("day") not in DAYS:
                err(dw, f"неизвестный день {d.get('day')!r}")
            for b in d.get("blocks", []):
                for i in b.get("items", []):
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
        check_macrocycle(path, ex_ids, cx_ids)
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
