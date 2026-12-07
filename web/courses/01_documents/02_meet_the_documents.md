---
title: "Meet the Documents"
subtitle: "Four real documents about Egypt: what is in them, and what is not"
minutes: 6
kernel: python
keys: []
---

The lab comes with four documents. They are real and public, and they are about Egypt, where
this workshop takes place: a quarterly note on the economy, the 2009 regulation of Egypt's
real estate tax law, a sheet on foreigners owning homes in Egypt, and a survey of housing
demand.

Your model has not read them. In the next lesson you give them to it. First, meet them.

```diagram
file: the-documents.svg
alt: "Four documents side by side: the GDP note (Ministry of Planning and Economic Development, 2026, 16 pages, 4 tables and 14 charts), highlighted in green; the tax regulation (Real Estate Taxation Authority, 2009, 18 pages, 22 articles and 2 tables); the ownership sheet (GAFI, the investment and free zones authority, 2026, 6 pages, one long table); and the housing survey (the World Bank with CAPMAS, 2019, 34 pages, 40 tables)."
caption: "The GDP note, in green, covers a period after your model was trained."
```

## Find them on this machine

The four PDFs are in the `data` folder of your lab folder. List it:

```bash
ls -lh data/
```

You should see four PDF files and `SOURCES.md`, which lists where each file came from and on
what basis it may be copied.

This cell opens each PDF and prints how many pages it has:

```python
import pypdfium2

import lab_config as cfg

total = 0
for pdf in sorted(cfg.DATA_DIR.glob("*.pdf")):
    pages = len(pypdfium2.PdfDocument(pdf))
    total += pages
    print(f"{pages:3} pages  {pdf.name}")
print(f"{total:3} pages in all")
```

You should see the page counts from the picture, and 74 pages in all.

Each section below ends with questions its document can answer. You will put some of them to
your model in the next lesson. If one makes you curious, select a page picture or the
document's title to open it right here, and look for the answer yourself.

## The GDP note

[Egypt's GDP Growth Rate during Q3 FY 2025/26](/data/gdp-note-q3-fy2025-26.pdf) is a quarterly
note from Egypt's Ministry of Planning and Economic Development, published in June 2026. It
covers January to March 2026, the third quarter of Egypt's fiscal year.

```document
file: gdp-note-q3-fy2025-26.pdf
page: 1
alt: "The top of page 1 of the GDP note: Egypt's emblem with the names of the country and the ministry in Arabic, the title Egypt's GDP Growth Rate during Q3 FY 2025/26, and the first points of the summary, which open with GDP growing by 5.0% in the quarter."
caption: "The top of page 1 of the GDP note"
```

It opens with a two-page summary. Pages 3 to 12 go through the quarter in detail, from
manufacturing, tourism and the Suez Canal to investment and trade, with 14 charts along the
way. Pages 13 to 15 hold four tables: growth and output for each economic activity, and GDP by
type of spending.

This is the document to watch. It covers a period after your model was trained, so the model
cannot know its figures.

Questions it can answer:

- How many vessels transited the Suez Canal in the third quarter of fiscal year 2025/26, and
  what were the canal's revenues?
- What was the construction sector's GDP at current prices in the third quarter of fiscal
  year 2025/26?
- How many passengers used Egypt's airports in the third quarter of fiscal year 2025/26?

## The tax regulation

The [executive regulation of the Building Tax Law](/data/building-tax-regulation-2009.pdf)
holds the detailed rules for Egypt's tax on real estate (Law 196 of 2008). The Minister of
Finance issued it on 3 August 2009 as Decision 493 (page 1). This file is the English version
from the Real Estate Taxation Authority.

```document
file: building-tax-regulation-2009.pdf
page: 1
alt: "The top of page 1 of the tax regulation: the heading, The decision of Minister of finance No (493) for the year 2009, to issue the executive regulation of the building tax law issued per law no (196) for the year 2008, and the opening of the decision, down to its first article."
caption: "The top of page 1 of the tax regulation"
```

The tax is charged on a building's estimated annual rental value, so most of the 22 articles
are about that estimate: who makes it, how often, and how a taxpayer can appeal against it.
The rest cover exemptions and collection. Pages 7 and 8 hold two guide tables for the
estimate.

Questions it can answer:

- How long does a taxpayer have to appeal an estimated rental value, and what deposit must be
  paid?
- By how much may a building's rental value rise when it is re-estimated every five years?

## The ownership sheet

[Ownership of Real Property for Private Residential Purposes by Non-Egyptians and their
Families](/data/foreign-home-ownership-2026.pdf) is a summary sheet from Egypt's General
Authority for Investment and Free Zones (GAFI). The file is dated April 2026.

```document
file: foreign-home-ownership-2026.pdf
page: 1
alt: "The top of page 1 of the ownership sheet: the heading, Ownership of Real Property for Private Residential Purposes by Non-Egyptians and their Families, and the start of a table with four columns: Treatment Granted to Foreign Investment, Legislative Basis, Text of the Governing Provision, and Competent Authority."
caption: "The top of page 1 of the ownership sheet"
```

The whole sheet is one table that runs for five pages (the sixth page is blank). It sets out
what a non-Egyptian may own, and beside each rule it quotes the text the rule comes from:
Law 230 of 1996, on non-Egyptians owning buildings and land (pages 1 to 3), and Prime Minister
Decree 548 of 2005, on homes in new urban communities and certain tourist areas (pages 3 to 5).

Questions it can answer:

- How many properties may a non-Egyptian own in Egypt for private residence, and how large can
  each be?
- In which tourist areas are non-Egyptians treated like Egyptians when they buy a home?

## The housing survey

[Housing Demand Survey for Egypt](/data/housing-demand-survey-2019.pdf) is a World Bank report
dated October 2019. Egypt's statistics agency, CAPMAS, ran the interviews between December 2018
and February 2019, with a sample of 10,300 households in eight governorates (pages 3 and 4).

It has six short chapters of text, each with its tables, 40 in all. They cover how households
live, what owners and renters pay, and who plans to move and where to. Renters are split by
contract: those under the old rent control law, and those under the rental law of 1996. The
tables call these the old and the new rent system.

```document
file: housing-demand-survey-2019.pdf
page: 22
alt: "The top of page 22 of the housing survey: Table V-1, renter households by type of owner, with a column for the new rent system and one for the old rent system, and under it Table V-2, renter households by location and type of contract, with a row for the old rental law and one for the new."
caption: "The top of page 22 of the housing survey"
```

Questions it can answer:

- What share of households own the home they live in, and what share rent?
- What was the average monthly rent under the new rent system compared with the old one?
- What share of people who want to buy a home would use a mortgage?

## What these documents cannot tell you

Each document says what was true when it was written, and nothing after that.

- The tax regulation is the text as first issued in 2009. The law behind it has been amended
  several times since, most recently in 2026. One example: in this text the exemption limit
  for a home is 6,000 pounds of annual rental value (page 14). It became 24,000 pounds in
  2014, and in March 2026 the Real Estate Taxation Authority announced a new limit of 100,000
  pounds. Neither change is in the file.
- The housing survey is a snapshot of early 2019. Its amounts in pounds predate the
  devaluations since 2022, and its old-rent figures predate the 2025 reform of old rent.
- The ownership sheet is a summary, and its English is not an official translation. The
  Arabic texts of the law and the decree are the ones that count.
- The GDP note reports one quarter, as published in June 2026. A later release may revise its
  figures.

Keep this in mind for the next lesson. Your model will answer from the documents you give it,
so its answers are only as current as those documents.

Nothing in this lab is legal or tax advice.

## Next

Ask your model about these documents, and see what it does, in
[Give the Model Your Documents](/learn/your-documents).
