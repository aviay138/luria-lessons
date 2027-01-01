# שיעורי הרב אבי לוריא

אתר שיעורים: הקלטה מלאה וסיכום כתוב לכל שיעור, מסודר לפי נושאים.
האתר הסטטי נבנה מתוך `data/lessons.json` — אין תלות בשום שירות בזמן ריצה.

- כתובת: https://luria.avihaydigital.com
- אחסון: GitHub Pages (ענף `main`, תיקיית השורש)

## מבנה

```
data/lessons.json   כל התוכן: פרטי האתר, נושאים, שיעורים, סיכומים
audio/              קובצי השמע (m4a / mp3)
assets/             style.css, app.js, icon.svg
build.mjs           בונה את כל דפי ה-HTML מתוך ה-JSON
index.html          עמוד הבית (נוצר)
t/<slug>.html       עמוד נושא (נוצר)
l/<id>.html         עמוד שיעור (נוצר)
sitemap.xml, robots.txt, manifest.webmanifest, 404.html  (נוצרים)
```

## הוספת שיעור

1. שמים את קובץ השמע ב-`audio/` (למשל `audio/07.m4a`).
2. מוסיפים רשומה ל-`lessons` ב-`data/lessons.json`:

```json
{
  "id": "07",
  "title": "שם השיעור",
  "topic": "שם הנושא",
  "audio": "audio/07.m4a",
  "duration": 3120,
  "date": "2027-01-08",
  "summary": {
    "lead": "פסקת פתיחה שמסכמת את השיעור כולו.",
    "sections": [
      { "h": "כותרת הקטע", "p": ["פסקה ראשונה", "פסקה שנייה"] }
    ],
    "points": ["נקודה לזכירה"]
  }
}
```

3. מריצים `node build.mjs` ודוחפים את השינויים ל-`main`.

נושא חדש: מוסיפים אותו ל-`topics` (`name`, `slug` באנגלית, `desc`), והשיעור משויך אליו לפי `topic`.

`l/demo.html` הוא עמוד דוגמה (noindex) שמראה איך נראה שיעור; הוא לא נכנס ל-sitemap.

## הרצה מקומית

```bash
python3 -m http.server 8080
```
