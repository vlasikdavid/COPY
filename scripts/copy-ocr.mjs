// Копіює мовні дані розпізнавання тексту з пакетів npm у vendor/ocr, звідки їх бере програма і збірка.
import { copyFileSync, mkdirSync } from 'node:fs'

mkdirSync('vendor/ocr', { recursive: true })
for (const l of ['ukr', 'eng']) copyFileSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `vendor/ocr/${l}.traineddata.gz`)
