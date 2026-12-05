#!/usr/bin/env python3
"""Seed essay questions into BrainTest through the admin UI using Playwright."""

from __future__ import annotations

import asyncio
import os
import sys
from typing import Any
from urllib.parse import urlparse

from playwright.async_api import (
    APIRequestContext,
    APIResponse,
    Page,
    async_playwright,
)

BASE_URL = os.getenv("BRAINTEST_BASE_URL", "http://localhost:3000").rstrip("/")
API_BASE_URL = os.getenv(
    "BRAINTEST_API_BASE_URL",
    f"{BASE_URL}/api/v1",
).rstrip("/")
ADMIN_EMAIL = os.getenv("BRAINTEST_ADMIN_EMAIL")
ADMIN_PASSWORD = os.getenv("BRAINTEST_ADMIN_PASSWORD")
HEADLESS = os.getenv("PLAYWRIGHT_HEADLESS", "true").strip().lower() not in {
    "0",
    "false",
    "no",
}

QUESTIONS: list[dict[str, Any]] = [
    # ==================== PRE TEST (20 Soal) ====================
    {
        "category": "PRE TEST",
        "question_text": "3.847 + 5.968 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Penjumlahan bilangan bulat: 3.847 + 5.968 = 9.815.",
        "reference_answer": "9815",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 9815 atau 9.815.",
    },
    {
        "category": "PRE TEST",
        "question_text": "7.204 - 3.867 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Pengurangan bilangan bulat: 7.204 - 3.867 = 3.337.",
        "reference_answer": "3337",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 3337 atau 3.337.",
    },
    {
        "category": "PRE TEST",
        "question_text": "48 x 37 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Perkalian bilangan bulat: 48 x 37 = 1.776.",
        "reference_answer": "1776",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 1776 atau 1.776.",
    },
    {
        "category": "PRE TEST",
        "question_text": "936 ÷ 24 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Pembagian bilangan bulat: 936 ÷ 24 = 39.",
        "reference_answer": "39",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 39.",
    },
    {
        "category": "PRE TEST",
        "question_text": "(3/4 x 280) + (2/5 x 150) = ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "(3/4 x 280) + (2/5 x 150) = 210 + 60 = 270.",
        "reference_answer": "270",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 270.",
    },
    {
        "category": "PRE TEST",
        "question_text": "18% dari 2.500 + 12% dari 1.500 = ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "(0,18 x 2.500) + (0,12 x 1.500) = 450 + 180 = 630.",
        "reference_answer": "630",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 630.",
    },
    {
        "category": "PRE TEST",
        "question_text": "96 ÷ 12 x (17 - 9) = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "96 ÷ 12 = 8, lalu 8 x (17 - 9) = 8 x 8 = 64.",
        "reference_answer": "64",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 64.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Jika 3x + 17 = 92, berapakah nilai x?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "3x = 92 - 17 = 75 -> x = 75 ÷ 3 = 25.",
        "reference_answer": "25",
        "rubric": "Nilai penuh (1 poin) jika jawaban menyatakan 25 atau x = 25.",
    },
    {
        "category": "PRE TEST",
        "question_text": "5/8 + 2/3 = ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Samakan penyebut ke 24: 15/24 + 16/24 = 31/24 (atau 1 7/24).",
        "reference_answer": "31/24 atau 1 7/24",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 31/24 atau 1 7/24.",
    },
    {
        "category": "PRE TEST",
        "question_text": "144 ÷ 12 + 35 x 2 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "(144 ÷ 12) + (35 x 2) = 12 + 70 = 82.",
        "reference_answer": "82",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 82.",
    },
    {
        "category": "PRE TEST",
        "question_text": "250 - (45 ÷ 5 x 8) = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "250 - (9 x 8) = 250 - 72 = 178 (catatan kunci PDF: -4.308 jika soal bermakna lain).",
        "reference_answer": "178",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 178.",
    },
    {
        "category": "PRE TEST",
        "question_text": "168 ÷ 12 + 24 x 3 - 17 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "14 + 72 - 17 = 69 (catatan kunci PDF: 17.038 jika soal bermakna lain).",
        "reference_answer": "69",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 69.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Tentukan angka selanjutnya dari pola: 7, 13, 25, 49, 97, ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Pola (2n - 1) atau selisih dikali 2 (+6, +12, +24, +48, +96): 97 + 96 = 193.",
        "reference_answer": "193",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 193.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Ibu memiliki 72 kue yang akan dibagikan secara merata kepada 9 anak. Berapa kue yang diterima setiap anak?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "72 kue ÷ 9 anak = 8 kue per anak.",
        "reference_answer": "8 kue",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 8 atau 8 kue.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Seorang pedagang memiliki 35 apel. Ia membeli lagi 26 apel. Kemudian, 18 apel terjual. Berapa apel yang masih dimiliki pedagang tersebut?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "35 + 26 - 18 = 43 apel.",
        "reference_answer": "43 apel",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 43 atau 43 apel.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Sebuah kelas memiliki 36 mahasiswa. Mereka dibagi menjadi 4 kelompok dengan jumlah anggota yang sama. Setiap kelompok kemudian mendapatkan 15 lembar kertas. Berapa total lembar kertas yang dibagikan kepada seluruh kelompok?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "4 kelompok x 15 lembar = 60 lembar kertas.",
        "reference_answer": "60 lembar",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 60 atau 60 lembar.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Sebuah bus menempuh perjalanan sejauh 240 km dalam waktu 4 jam. Jika bus tersebut melanjutkan perjalanan sejauh 120 km dengan kecepatan yang sama, berapa total waktu yang dibutuhkan untuk menempuh seluruh perjalanan?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Kecepatan = 240/4 = 60 km/jam. Waktu tambahan = 120/60 = 2 jam. Total waktu = 4 + 2 = 6 jam.",
        "reference_answer": "6 jam",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 6 atau 6 jam.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Seorang pedagang membeli 5 karung beras. Setiap karung memiliki berat 20 kg. Beras tersebut kemudian dikemas menjadi paket masing-masing 4 kg. Berapa paket beras yang dapat dibuat?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Total beras = 5 x 20 = 100 kg. Banyak paket = 100 ÷ 4 = 25 paket.",
        "reference_answer": "25 paket",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 25 atau 25 paket.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Sebuah toko memiliki 15 kotak minuman. Setiap kotak berisi 24 botol. Sebanyak 86 botol terjual pada pagi hari dan 74 botol pada siang hari. Berapa botol yang masih tersisa?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Total awal = 15 x 24 = 360 botol. Terjual = 86 + 74 = 160 botol. Sisa = 360 - 160 = 200 botol.",
        "reference_answer": "200 botol",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 200 atau 200 botol.",
    },
    {
        "category": "PRE TEST",
        "question_text": "Sebuah kelas mengumpulkan uang sebesar Rp480.000. Uang tersebut dibagi rata kepada 12 kelompok untuk membeli perlengkapan. Setiap kelompok menggunakan Rp25.000 dan sisanya dikumpulkan kembali. Berapa total uang yang tersisa dari seluruh kelompok?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Uang per kelompok = 480.000 ÷ 12 = Rp40.000. Sisa per kelompok = 40.000 - 25.000 = Rp15.000. Total sisa = 15.000 x 12 = Rp180.000.",
        "reference_answer": "Rp180.000",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 180000, 180.000, atau Rp180.000.",
    },
    # ==================== POST TEST (20 Soal) ====================
    {
        "category": "POST TEST",
        "question_text": "4.628 + 5.397 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Penjumlahan bilangan bulat: 4.628 + 5.397 = 10.025.",
        "reference_answer": "10.025",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 10025 atau 10.025.",
    },
    {
        "category": "POST TEST",
        "question_text": "8.305 - 4.769 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Pengurangan bilangan bulat: 8.305 - 4.769 = 3.536.",
        "reference_answer": "3.536",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 3536 atau 3.536.",
    },
    {
        "category": "POST TEST",
        "question_text": "56 x 34 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Perkalian bilangan bulat: 56 x 34 = 1.904.",
        "reference_answer": "1.904",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 1904 atau 1.904.",
    },
    {
        "category": "POST TEST",
        "question_text": "1.152 ÷ 32 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Pembagian bilangan bulat: 1.152 ÷ 32 = 36.",
        "reference_answer": "36",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 36.",
    },
    {
        "category": "POST TEST",
        "question_text": "42.650 + 31.240 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Penjumlahan bilangan bulat: 42.650 + 31.240 = 73.890.",
        "reference_answer": "73.890",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 73890 atau 73.890.",
    },
    {
        "category": "POST TEST",
        "question_text": "16% dari 3.000 + 14% dari 2.000 = ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "(0,16 x 3.000) + (0,14 x 2.000) = 480 + 280 = 760.",
        "reference_answer": "760",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 760.",
    },
    {
        "category": "POST TEST",
        "question_text": "108 ÷ 12 x (19 - 11) = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "108 ÷ 12 = 9, lalu 9 x (19 - 11) = 9 x 8 = 72.",
        "reference_answer": "72",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 72.",
    },
    {
        "category": "POST TEST",
        "question_text": "Jika 4x + 19 = 111, berapakah nilai x?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "4x = 111 - 19 = 92 -> x = 92 ÷ 4 = 23.",
        "reference_answer": "23",
        "rubric": "Nilai penuh (1 poin) jika jawaban menyatakan 23 atau x = 23.",
    },
    {
        "category": "POST TEST",
        "question_text": "168 ÷ 12 + 35 x 2 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "(168 ÷ 12) + (35 x 2) = 14 + 70 = 84.",
        "reference_answer": "84",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 84.",
    },
    {
        "category": "POST TEST",
        "question_text": "Ayah memiliki 96 kue yang akan dibagikan secara merata kepada 8 anak. Berapa kue yang diterima setiap anak?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "96 kue ÷ 8 anak = 12 kue per anak.",
        "reference_answer": "12 kue",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 12 atau 12 kue.",
    },
    {
        "category": "POST TEST",
        "question_text": "350 - (42 x 6) = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "350 - 252 = 98.",
        "reference_answer": "98",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 98.",
    },
    {
        "category": "POST TEST",
        "question_text": "168 ÷ 12 + 24 x 3 - 19 = ...",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "14 + 72 - 19 = 67.",
        "reference_answer": "67",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 67.",
    },
    {
        "category": "POST TEST",
        "question_text": "Tentukan angka selanjutnya dari pola: 6, 13, 27, 55, 111, ...",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Pola (2n + 1) atau selisih dikali 2 (+7, +14, +28, +56, +112): 111 + 112 = 223.",
        "reference_answer": "223",
        "rubric": "Nilai penuh (1 poin) jika jawaban akhir bernilai 223.",
    },
    {
        "category": "POST TEST",
        "question_text": "Ibu memiliki 96 kue yang dibagikan secara merata kepada 12 anak. Berapa kue yang diterima setiap anak?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "96 kue ÷ 12 anak = 8 kue per anak.",
        "reference_answer": "8 kue",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 8 atau 8 kue.",
    },
    {
        "category": "POST TEST",
        "question_text": "Seorang pedagang memiliki 52 pensil. Ia membeli lagi 38 pensil, kemudian menjual 29 pensil. Berapa pensil yang tersisa?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "52 + 38 - 29 = 61 pensil.",
        "reference_answer": "61 pensil",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 61 atau 61 pensil.",
    },
    {
        "category": "POST TEST",
        "question_text": "Sebuah kelas memiliki 45 mahasiswa yang dibagi menjadi 5 kelompok. Setiap kelompok mendapatkan 14 lembar kertas. Berapa total kertas yang dibagikan?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "5 kelompok x 14 lembar = 70 lembar kertas.",
        "reference_answer": "70 lembar",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 70 atau 70 lembar.",
    },
    {
        "category": "POST TEST",
        "question_text": "Sebuah bus menempuh jarak 200 km dalam waktu 4 jam. Jika bus melanjutkan perjalanan sejauh 150 km dengan kecepatan yang sama, berapa total waktu perjalanan?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Kecepatan = 200/4 = 50 km/jam. Waktu tambahan = 150/50 = 3 jam. Total waktu = 4 + 3 = 7 jam.",
        "reference_answer": "7 jam",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 7 atau 7 jam.",
    },
    {
        "category": "POST TEST",
        "question_text": "Seorang pedagang memiliki 8 karung beras. Setiap karung memiliki berat 20 kg. Beras tersebut dikemas menjadi paket masing-masing 4 kg. Berapa paket yang dihasilkan?",
        "question_type": "Essay",
        "difficulty": "Easy",
        "points": 1,
        "explanation": "Total beras = 8 x 20 = 160 kg. Banyak paket = 160 ÷ 4 = 40 paket.",
        "reference_answer": "40 paket",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 40 atau 40 paket.",
    },
    {
        "category": "POST TEST",
        "question_text": "Sebuah toko memiliki 16 kotak minuman. Setiap kotak berisi 25 botol. Sebanyak 90 botol terjual pada pagi hari dan 70 botol pada siang hari. Berapa botol yang tersisa?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Total awal = 16 x 25 = 400 botol. Terjual = 90 + 70 = 160 botol. Sisa = 400 - 160 = 240 botol.",
        "reference_answer": "240 botol",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 240 atau 240 botol.",
    },
    {
        "category": "POST TEST",
        "question_text": "Sebuah kelompok memiliki uang Rp720.000 yang dibagikan secara merata kepada 12 anggota. Setiap anggota menggunakan Rp40.000. Berapa total uang yang tersisa?",
        "question_type": "Essay",
        "difficulty": "Medium",
        "points": 1,
        "explanation": "Uang per anggota = 720.000 ÷ 12 = Rp60.000. Sisa per anggota = 60.000 - 40.000 = Rp20.000. Total sisa = 20.000 x 12 = Rp240.000.",
        "reference_answer": "Rp240.000",
        "rubric": "Nilai penuh (1 poin) jika jawaban bernilai 240000, 240.000, atau Rp240.000.",
    },
]

CATEGORIES = ("PRE TEST", "POST TEST")
EXPECTED_QUESTION_COUNT = 40
PAGE_SIZE = 100


def normalize_question_text(text: str) -> str:
    return text.strip().casefold()


def validate_questions(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not questions:
        raise ValueError(
            "QUESTIONS is empty. Paste the prepared question dictionaries into "
            "the QUESTIONS list in this script."
        )
    if len(questions) != EXPECTED_QUESTION_COUNT:
        raise ValueError(
            f"QUESTIONS harus berisi tepat {EXPECTED_QUESTION_COUNT} soal; "
            f"saat ini ada {len(questions)}."
        )
    category_counts = {
        category: sum(item.get("category") == category for item in questions)
        for category in CATEGORIES
    }
    if category_counts != {"PRE TEST": 20, "POST TEST": 20}:
        raise ValueError(
            "QUESTIONS harus berisi 20 PRE TEST dan 20 POST TEST; "
            f"saat ini {category_counts}."
        )

    validated: list[dict[str, Any]] = []
    seen_texts: set[str] = set()

    for index, item in enumerate(questions, start=1):
        if not isinstance(item, dict):
            raise ValueError(f"Soal #{index} harus berupa dictionary.")

        text = item.get("question_text")
        category = item.get("category")
        if not isinstance(text, str) or not text.strip():
            raise ValueError(f"Soal #{index}: question_text wajib diisi.")
        question_type = item.get("question_type", "Essay")
        if not isinstance(question_type, str) or question_type.casefold() != "essay":
            raise ValueError(f"Soal #{index}: question_type harus Essay.")
        text = text.strip()
        if len(text) > 5000:
            raise ValueError(f"Soal #{index}: question_text melebihi 5000 karakter.")
        normalized_text = normalize_question_text(text)
        if normalized_text in seen_texts:
            raise ValueError(f"question_text duplikat di QUESTIONS pada soal #{index}.")
        seen_texts.add(normalized_text)
        if category not in CATEGORIES:
            raise ValueError(
                f"Soal #{index}: category harus salah satu dari {CATEGORIES}."
            )

        difficulty = item.get("difficulty", "medium")
        if not isinstance(difficulty, str):
            raise ValueError(f"Soal #{index}: difficulty tidak valid.")
        difficulty = difficulty.casefold()
        if difficulty not in {"easy", "medium", "hard"}:
            raise ValueError(f"Soal #{index}: difficulty tidak valid.")

        points = item.get("points")
        if (
            isinstance(points, bool)
            or not isinstance(points, int)
            or not 1 <= points <= 1000
        ):
            raise ValueError(f"Soal #{index}: points harus integer antara 1 dan 1000.")

        normalized = {
            "question_text": text,
            "category": category,
            "difficulty": difficulty,
            "points": points,
        }
        for field, max_length in (
            ("explanation", 5000),
            ("reference_answer", 50000),
            ("rubric", 20000),
        ):
            value = item.get(field, "")
            if value is None:
                value = ""
            if not isinstance(value, str):
                raise ValueError(f"Soal #{index}: {field} harus berupa teks.")
            if len(value) > max_length:
                raise ValueError(
                    f"Soal #{index}: {field} melebihi {max_length} karakter."
                )
            normalized[field] = value
        validated.append(normalized)

    return validated


async def require_api_success(
    response: APIResponse,
    expected_status: int,
    endpoint: str,
) -> Any:
    if response.status != expected_status:
        raise RuntimeError(
            f"API {endpoint} mengembalikan HTTP {response.status}; "
            f"seharusnya {expected_status}."
        )
    return await response.json()


async def fetch_all(
    api: APIRequestContext,
    token: str,
    endpoint: str,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    page_number = 1

    while True:
        response = await api.get(
            f"{API_BASE_URL}{endpoint}",
            params={"page": page_number, "per_page": PAGE_SIZE},
            headers={"Authorization": f"Bearer {token}"},
        )
        payload = await require_api_success(response, 200, endpoint)
        items = payload.get("data")
        meta = payload.get("meta")
        if not isinstance(items, list) or not isinstance(meta, dict):
            raise RuntimeError(f"Format respons API {endpoint} tidak sesuai.")
        results.extend(items)
        total = meta.get("total")
        if not isinstance(total, int):
            raise RuntimeError(f"Metadata pagination API {endpoint} tidak valid.")
        if len(results) >= total:
            return results
        page_number += 1


async def ensure_categories(api: APIRequestContext, token: str) -> dict[str, str]:
    categories = await fetch_all(api, token, "/categories")
    category_ids = {
        category["name"].strip().casefold(): category["id"]
        for category in categories
        if isinstance(category.get("name"), str) and category.get("id")
    }

    for name in CATEGORIES:
        key = name.casefold()
        if key in category_ids:
            print(f"Kategori tersedia: {name}")
            continue

        response = await api.post(
            f"{API_BASE_URL}/categories",
            data={"name": name, "description": None},
            headers={"Authorization": f"Bearer {token}"},
        )
        category = await require_api_success(response, 201, "/categories")
        category_ids[key] = category["id"]
        print(f"Kategori dibuat: {name}")

    return {name: category_ids[name.casefold()] for name in CATEGORIES}


async def login(page: Page) -> str:
    await page.goto(f"{BASE_URL}/login", wait_until="domcontentloaded")
    await page.locator('input[name="email"]').fill(ADMIN_EMAIL or "")
    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD or "")

    async with page.expect_response(
        lambda response: urlparse(response.url).path.endswith("/auth/login")
        and response.request.method == "POST"
    ) as response_info:
        await page.get_by_role("button", name="Sign in").click()

    response = await response_info.value
    payload = await require_api_success(response, 200, "/auth/login")
    token = payload.get("access_token")
    if not isinstance(token, str) or not token:
        raise RuntimeError("Login berhasil tetapi access token tidak ditemukan.")
    return token


async def create_question(
    page: Page,
    question: dict[str, Any],
    category_id: str,
) -> None:
    await page.get_by_role("button", name="New question").click()
    dialog = page.get_by_role("dialog", name="Create question")

    await dialog.get_by_label("Question text").fill(question["question_text"])
    await dialog.get_by_label("Question type").select_option("essay")
    await dialog.get_by_label("Category").select_option(value=category_id)
    await dialog.get_by_label("Difficulty").select_option(question["difficulty"])
    await dialog.get_by_label("Points").fill(str(question["points"]))
    await dialog.get_by_label("Explanation").fill(question["explanation"])
    await dialog.get_by_label("Reference answer (Admin only)").fill(
        question["reference_answer"]
    )
    await dialog.get_by_label("Grading rubric (Admin only)").fill(question["rubric"])

    async with page.expect_response(
        lambda response: urlparse(response.url).path.endswith("/questions")
        and response.request.method == "POST"
    ) as response_info:
        await dialog.get_by_role("button", name="Create question").click()

    response = await response_info.value
    saved = await require_api_success(response, 201, "/questions")
    if saved.get("question_text") != question["question_text"]:
        raise RuntimeError("Respons API tidak berisi question_text yang diminta.")
    if saved.get("category_id") != category_id:
        raise RuntimeError("Respons API tidak berisi kategori yang diminta.")
    await dialog.wait_for(state="hidden")


async def run() -> None:
    questions = validate_questions(QUESTIONS)
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        raise ValueError(
            "Set environment variables BRAINTEST_ADMIN_EMAIL dan "
            "BRAINTEST_ADMIN_PASSWORD sebelum menjalankan script."
        )

    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(headless=HEADLESS)
        api: APIRequestContext | None = None
        try:
            api = await playwright.request.new_context()
            context = await browser.new_context()
            page = await context.new_page()
            token = await login(page)

            category_ids = await ensure_categories(api, token)
            existing_questions = await fetch_all(api, token, "/questions")
            existing_texts = {
                normalize_question_text(question["question_text"])
                for question in existing_questions
                if isinstance(question.get("question_text"), str)
            }

            await page.goto(
                f"{BASE_URL}/admin/questions",
                wait_until="domcontentloaded",
            )
            question_bank_heading = page.locator("h2").filter(
                has_text="Question Bank"
            )
            await question_bank_heading.wait_for()
            if await question_bank_heading.count() != 1:
                raise RuntimeError("Expected exactly one Question Bank page heading.")

            for index, question in enumerate(questions, start=1):
                category = question["category"]
                text = question["question_text"]
                normalized_text = normalize_question_text(text)
                if normalized_text in existing_texts:
                    print(
                        f"[{index:02}/{len(questions)}] [{category}] "
                        "SKIP - question_text sudah ada"
                    )
                    continue

                try:
                    await create_question(page, question, category_ids[category])
                except Exception as error:
                    print(
                        f"[{index:02}/{len(questions)}] [{category}] "
                        f"GAGAL - {error}",
                        flush=True,
                    )
                    raise

                existing_texts.add(normalized_text)
                print(
                    f"[{index:02}/{len(questions)}] [{category}] BERHASIL",
                    flush=True,
                )
        finally:
            if api:
                await api.dispose()
            await browser.close()


def main() -> int:
    try:
        asyncio.run(run())
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
