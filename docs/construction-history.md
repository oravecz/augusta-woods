# Construction dates and evidence

The scene uses one chronology for all **44 residences**: 42 subdivision homes and the two older houses. Original documents were visually reviewed, matched by legal lot and parcel, and compiled into [construction_history.json](../data/processed/construction_history.json).

For the 42 subdivision homes, **35 have dated permit evidence** and **21 have a documented final zoning certificate or passed original site inspection**. The other 21 finishes remain estimates. Permits are start proxies, not observed digging dates. No exact first excavation day was established in this review. The two pre-subdivision homes retain clearly marked annual estimates.

Each record in that file cites its original document's filename, download URL and page. The downloaded packets, their manifest and a summary CSV stay in the untracked `output/research/` folder, because the permit files contain residents' contact details. The packet corpus contains 74 original public files, including later files which preserve useful original-era surveys; it does not imply 74 original home permits.

## How the scene uses the evidence

- A legible original house-permit date sets the animation's **start proxy**, labeled as an estimate of construction start. Calendar dates retain actual leap-year/day precision.
- A final zoning certificate sets an endpoint labeled **Zoning compliance approved**. A documented original site pass without a final certificate is labeled **Site inspection passed**. Neither is presented as a verified last day of physical work.
- Explicit foundation observations and later incomplete/passed site inspections anchor continuous progress. Generic foundation-footprint measurements are not automatically treated as proof that framing had not begun. Unobserved intermediate stages remain interpolated estimates.
- Temporary approval is never relabeled as a final certificate. If only temporary/unfinished-site evidence survives, the scene uses an **explicitly estimated two-month site-finish tail** after the last such event. This is a display estimate, not an observed completion or a recorded deadline.
- Without a completion record, a dated permit uses a nine-month estimated window unless later unfinished/foundation evidence requires an extension. With only an Auditor year, the nine-month window is an annual estimate ending near that year's end. The two pre-1990 houses keep their half-year rise and have no truck routine.
- Trucks, excavation, building appearance, tree clearance, completion counts, focus and drone choreography use the same progress. Outbuildings still render, but a parcel counts as one residence.
- Active scroll eras are derived from these windows: main buildout includes 7504's October 12, 2006 approval; infill starts with 7572's August 11, 2015 permit and includes its explicitly estimated 2016 finish. Step count is computed, currently 261.

## Per-home animation references

Every start below is a proxy or estimate. A `c.` prefix marks an estimated month/year. The finish basis distinguishes documented approvals from estimates.

| Address | Start reference | Finish reference | Finish basis |
| --- | --- | --- | --- |
| 4802 AUGUSTA WOODS CT | c. Apr 2005 | c. May 2006 | Estimated finish |
| 4832 AUGUSTA WOODS CT | Sep 22, 2004 | Apr 28, 2006 | Site inspection passed |
| 4858 AUGUSTA WOODS CT | c. Apr 2005 | c. Dec 2005 | Estimated finish |
| 4863 AUGUSTA WOODS CT | Jun 23, 2000 | Jun 18, 2001 | Zoning compliance approved |
| 4882 AUGUSTA WOODS CT | Aug 10, 2001 | Jun 20, 2002 | Zoning compliance approved |
| 4889 AUGUSTA WOODS CT | Aug 10, 2001 | Jun 4, 2002 | Zoning compliance approved |
| 4900 AUGUSTA WOODS CT | Aug 30, 2000 | c. Oct 2001 | Estimated finish |
| 4907 AUGUSTA WOODS CT | Jul 21, 2004 | Jul 1, 2005 | Zoning compliance approved |
| 4914 AUGUSTA WOODS CT | c. Jul 1987 | c. Jan 1988 | Estimated finish |
| 4918 AUGUSTA WOODS CT | Mar 29, 2001 | Jan 14, 2002 | Zoning compliance approved |
| 7475 AUGUSTA WOODS TER | c. Apr 2003 | c. Dec 2003 | Estimated finish |
| 7478 FRASIER RD | May 25, 2001 | Jan 17, 2002 | Zoning compliance approved |
| 7479 AUGUSTA WOODS TER | May 20, 2002 | c. Mar 2003 | Estimated finish |
| 7482 AUGUSTA WOODS TER | Sep 5, 2001 | Oct 30, 2002 | Zoning compliance approved |
| 7483 AUGUSTA WOODS TER | Dec 20, 2002 | c. Mar 2004 | Estimated finish |
| 7494 FRASIER RD | Oct 31, 2002 | c. Jan 2004 | Estimated finish |
| 7504 AUGUSTA WOODS TER | Dec 8, 2005 | Oct 12, 2006 | Zoning compliance approved |
| 7505 FRASIER RD | May 19, 2000 | c. Jul 2001 | Estimated finish |
| 7506 FRASIER RD | Jun 21, 2001 | Jul 2, 2002 | Zoning compliance approved |
| 7522 FRASIER RD | May 19, 2000 | c. Jun 2001 | Estimated finish |
| 7528 AUGUSTA WOODS TER | c. Jul 1984 | c. Jan 1985 | Estimated finish |
| 7534 FRASIER RD | Jul 24, 2000 | Jun 22, 2001 | Zoning compliance approved |
| 7547 FRASIER RD | May 19, 2000 | c. Jul 2001 | Estimated finish |
| 7550 FRASIER RD | Jan 8, 2001 | c. Dec 2001 | Estimated finish |
| 7553 AUGUSTA WOODS TER | c. Apr 2005 | c. Dec 2005 | Estimated finish |
| 7560 AUGUSTA WOODS TER | c. Apr 2003 | c. Dec 2003 | Estimated finish |
| 7563 FRASIER RD | Jun 8, 2000 | Aug 30, 2001 | Zoning compliance approved |
| 7566 AUGUSTA WOODS TER | c. Apr 2002 | c. Dec 2002 | Estimated finish |
| 7566 FRASIER RD | Dec 12, 2000 | Sep 6, 2001 | Zoning compliance approved |
| 7572 AUGUSTA WOODS TER | Aug 11, 2015 | c. May 2016 | Estimated finish |
| 7579 FRASIER RD | May 19, 2000 | c. Jul 2001 | Estimated finish |
| 7582 AUGUSTA WOODS TER | Jul 15, 2003 | Feb 3, 2005 | Zoning compliance approved |
| 7582 FRASIER RD | Jan 5, 2001 | Sep 6, 2001 | Zoning compliance approved |
| 7595 FRASIER RD | May 3, 2001 | c. Jul 2002 | Estimated finish |
| 7598 FRASIER RD | Oct 17, 2000 | Sep 6, 2001 | Zoning compliance approved |
| 7601 AUGUSTA WOODS TER | Apr 9, 2003 | c. Jan 2004 | Estimated finish |
| 7604 AUGUSTA WOODS TER | c. Mar 2004 | c. Dec 2004 | Estimated finish |
| 7611 FRASIER RD | Jun 2, 2000 | c. Jul 2001 | Estimated finish |
| 7614 FRASIER RD | Jul 13, 2000 | Jun 5, 2001 | Zoning compliance approved |
| 7627 FRASIER RD | Dec 6, 2000 | Dec 3, 2001 | Zoning compliance approved |
| 7628 FRASIER RD | Jan 9, 2001 | Jan 9, 2002 | Zoning compliance approved |
| 7638 FRASIER RD | Jul 16, 2002 | c. Jul 2003 | Estimated finish |
| 7639 FRASIER RD | Dec 15, 2000 | Aug 24, 2001 | Zoning compliance approved |
| 7646 FRASIER RD | Aug 20, 2002 | Jul 14, 2003 | Zoning compliance approved |

## Corrections and remaining gaps

Original lot descriptions corrected portal-index mistakes: Tempesta permit 2000604 belongs to **7534 Frasier Road, lot 3876**, despite being indexed as 7522; permit 20020061 is a later **Frasier** addition and not the original 7582 Terrace house. Catalog dates in the 2010s for some original 2002 permits were replaced by the actual issuance dates visible on the originals. Fax/receipt dates and temporary-certificate deadlines are not treated as construction observations. Conflicting annotations remain in each record's notes.

For 7504, the model no longer completes on January 1, 2006: it follows the December 8, 2005 permit, February 1, 2006 foundation observation, September 20 unfinished-site inspection, October 10 pass and October 12 zoning certificate. For 7572, construction no longer occurs in 2014 before its August 2015 permit; its final completion record remains unavailable.

To replace the remaining estimates, obtain the county's original building permit/footing/foundation/framing/final inspection histories and occupancy records. No request for them has been sent.

## Reproducing the data

1. Run `bun scripts/fetch-construction-records.ts` to retrieve public township catalogs and matching files.
2. Run `uv run --no-project --with pymupdf python scripts/extract-construction-records.py` to prepare searchable page text and review images. OCR is only a locator; visually verify dates on originals.
3. Review the property batches using the evidence rules above, preserving missing/ambiguous cases and source pages.
4. Run `bun scripts/build-construction-history.ts` to validate identities, dates and source references and generate the offline dataset.
5. Run `bun scripts/report-construction-history.ts` to update this table and the CSV.

Validation: `bun scripts/check-construction-timing.ts`, `bun scripts/check-construction-camera.ts`, `bun scripts/check-construction-rendering.ts`, existing canopy/pre-development checks, and `bun run build`.

Source: Genoa Township's public zoning records and the Delaware County, Ohio Auditor's parcel/GIS data. Reviewed December 23, 2026. The production build uses the checked-in JSON and needs no record downloads.
