import { constructionDateToYear, timingForAddress } from "./constructionTiming";
import { SCHOTTENSTEIN_BOUGHT, ZONE_SINCE } from "../scene/landOwners";
import { TIMELINE_END_YEAR, TIMELINE_START_YEAR } from "../scene/timeline";

export type MilestoneRegion = "tracts" | "south-tract" | "block-east" | "highland-s2"
  | "phase1" | "phase2" | "court" | "frasier" | "neighborhood" | "court-terrace";

export interface EraChapter {
  id: string;
  minYear: number;
  era: string;
  title: string;
  /** Short name beside the previous/next arrows. */
  label: string;
  body: string;
  /** `holdSteps` keeps the camera on this subject past the usual opening steps. */
  focus: { region: MilestoneRegion; addresses?: string[]; holdSteps?: number };
}

// A single ordered narrative/focus schedule keeps each card and camera on the same event.
// Exact dates use calendar conversion. Year-only/inferred events retain their stated precision.
const chapters: EraChapter[] = [
  {
    minYear: TIMELINE_START_YEAR,
    era: "January 1984",
    title: "Two owners off Africa Road",
    id: "two-tracts",
    label: "Two owners",
    focus: { region: "tracts" },
    body: "The land that becomes Augusta Woods is two properties. The county's 1981 tax map shows Forrest Wagner with 24.9 acres to the north and James Rumbaugh with 25 acres to the south.",
  },
  {
    minYear: constructionDateToYear("1984-04-16"),
    era: "April 16, 1984",
    title: "The Blocks buy both properties",
    id: "block-purchase",
    label: "The Blocks buy",
    focus: { region: "tracts" },
    body: "Francis and Suzanne Block buy all 49.9 acres. The house at 7528 is built on the northern half the next year.",
  },
  {
    minYear: constructionDateToYear("1986-09-05"),
    era: "September 5, 1986",
    title: "The southern half goes to the Pingues",
    id: "pingue-purchase",
    label: "The Pingues buy",
    focus: { region: "south-tract" },
    body: "Giuseppe Pingue takes title to the southern 25 acres, and the house at 4914 is built there in 1988. The Blocks keep the northern 24.9 acres.",
  },
  {
    minYear: SCHOTTENSTEIN_BOUGHT,
    era: "Most likely fall 1988",
    title: "The Blocks sell to M/I Schottenstein Homes",
    id: "block-mi-sale",
    label: "Blocks sell 10 acres",
    focus: { region: "block-east" },
    body: "About 10 acres at the east end of the Blocks' remaining 24.9 acres go to M/I Schottenstein Homes for Highland Lakes. The Blocks keep about 15 acres, which later become the Augusta Woods II plat.",
  },
  {
    minYear: ZONE_SINCE.highland_lakes_s2,
    era: "March 12, 1992",
    title: "Highland Lakes South Section 2 plat is recorded",
    id: "highland-plat",
    label: "Highland Lakes plat",
    focus: { region: "highland-s2" },
    body: "M/I Schottenstein Homes records the 73-lot plat, including the 10 acres bought from the Blocks. The eastern end of their former tract is now part of Highland Lakes South Section 2.",
  },
  {
    // Only the build year is recorded; show this year-only chapter after the dated plat chapter.
    // Auditor GIS layer 0, SUB_NAME = 'HIGHLAND LAKES SOUTH SEC 2', all 73 lots (checked December 23, 2026).
    // Earliest YRBUILT: 1992, at 4990, 5014, 5038, 5058, 5094, 5105, 5145 and 5211 Saint Andrews Drive.
    minYear: 1992.65,
    era: "1992",
    title: "First homes in Highland Lakes South Section 2",
    id: "highland-first-homes",
    label: "Highland Lakes homes",
    focus: { region: "highland-s2" },
    body: "The County Auditor dates eight homes on Saint Andrews Drive to this year, the earliest construction year recorded in Highland Lakes South Section 2.",
  },
  {
    minYear: constructionDateToYear("1996-05-24"),
    era: "May 24, 1996",
    title: "The Pingue land is sold",
    id: "pingue-development-sale",
    label: "Pingue land sold",
    focus: { region: "phase1" },
    body: "Joanna Pingue sells about 20 of the family's 25 acres to Edgemont Development and keeps the 5 acres around the house at 4914.",
  },
  {
    minYear: constructionDateToYear("1999-04-05"),
    era: "April 5, 1999",
    title: "Augusta Woods plat: street plans approved",
    id: "phase1-clearing",
    label: "Street plans",
    focus: { region: "phase1" },
    body: "Delaware County approves the street, storm and water plans for the Augusta Woods plat. The land was most likely cleared over the next year. County minutes from April 10, 2000 say construction had already started.",
  },
  {
    minYear: constructionDateToYear("1999-09-14"),
    era: "September 14, 1999",
    title: "The Block land is sold",
    id: "block-development-sale",
    label: "Block land sold",
    // Cards on both tracts follow within a step, so one frame holds both.
    focus: { region: "tracts" },
    body: "Suzanne Block sells the 15 acres that will become the Augusta Woods II plat to Edgemont Development. The other 10 acres, to the east, had become part of Highland Lakes by 1992.",
  },
  {
    minYear: constructionDateToYear("2000-04-12"),
    era: "April 12, 2000",
    title: "The Augusta Woods plat is recorded",
    id: "augusta-plat",
    label: "Augusta Woods plat",
    focus: { region: "phase1" },
    body: "The 32-lot plat is recorded, and Edgemont Development's land passes to Augusta Land Corporation the same day. Deed restrictions follow on May 25, giving owners the right to form a homeowners' association.",
  },
  {
    minYear: constructionDateToYear("2000-06-08"),
    era: "June 8, 2000",
    title: "First lot sold to a family",
    id: "first-family-lot",
    label: "First family lot",
    // The next card, on Lot 3871, opens about a step later; keep both lots in frame.
    focus: { region: "phase1", addresses: ["7595 FRASIER RD", "4863 AUGUSTA WOODS CT"] },
    body: "Joe and Melanie Wollenberg buy the lot at 7595 Frasier Road, the first in the Augusta Woods plat to go to a family.",
  },
  {
    minYear: constructionDateToYear("2000-11-27"),
    era: "November 27, 2000",
    title: "4914 is sold, free of the restrictions",
    id: "4914-sale",
    label: "4914 sold",
    focus: { region: "south-tract", addresses: ["4914 AUGUSTA WOODS CT"] },
    body: "Joanna Pingue sells the 1988 house at 4914 Augusta Woods Court. The developer's affidavit, recorded with the sale, says the lot is not covered by the deed restrictions.",
  },
  {
    minYear: 2001.05,
    era: "Early 2001",
    title: "Clearing for the Augusta Woods II plat",
    id: "phase2-clearing",
    label: "Land clearing",
    focus: { region: "phase2" },
    body: "The county and Augusta Land Corporation sign the agreement for the Augusta Woods II plat on January 2. Clearing most likely follows, and the Blocks' two barns and old driveway come down.",
  },
  {
    minYear: constructionDateToYear("2001-08-28"),
    era: "August 28, 2001",
    title: "The Augusta Woods II plat is recorded",
    id: "augusta-ii-plat",
    label: "Augusta Woods II plat",
    focus: { region: "phase2" },
    body: "The second plat adds 15 lots along Augusta Woods Terrace. The county had reported the road complete on August 20, and deed restrictions follow on September 10.",
  },
  {
    // Auditor transfers, builder to family: 7628 (Jan 2), 7627 (Jan 7), 4918 (Jan 18), 7478 (Jan 25).
    minYear: constructionDateToYear("2002-01-02"),
    era: "January 2002",
    title: "Four new homes in the Augusta Woods plat are sold",
    id: "january-2002-sales",
    label: "Four homes sold",
    focus: { region: "phase1", addresses: ["7628 FRASIER RD", "7627 FRASIER RD", "4918 AUGUSTA WOODS CT", "7478 FRASIER RD"] },
    body: "Builders sell 7628, 7627 and 7478 Frasier Road and 4918 Augusta Woods Court to families within the month.",
  },
  {
    // Recorder document 200200017901.
    minYear: constructionDateToYear("2002-04-17"),
    era: "April 17, 2002",
    title: "The Blocks' old house is sold",
    id: "block-house-sale",
    label: "Blocks' house sold",
    focus: { region: "phase2", addresses: ["7528 AUGUSTA WOODS TER"] },
    body: "Augusta Land Corporation's deed to Scott Armstrong is recorded for the 1985 house at 7528 Augusta Woods Terrace and its two lots. The deed completes an earlier, unrecorded land contract.",
  },
  {
    // Auditor transfer; no earlier builder-to-family sale exists for a new house on the 15 lots.
    minYear: constructionDateToYear("2002-08-15"),
    era: "August 15, 2002",
    title: "First new home sold in the Augusta Woods II plat",
    id: "first-phase2-home-sale",
    label: "7482 sold",
    focus: { region: "phase2", addresses: ["7482 AUGUSTA WOODS TER"] },
    body: "John and Joyce Kwasnik buy 7482 Augusta Woods Terrace from its builder. The township issues its final zoning certificate on October 30.",
  },
  {
    // Commissioners' Journal 43, p. 498, Resolution 02-1253.
    minYear: constructionDateToYear("2002-09-30"),
    era: "September 30, 2002",
    title: "Augusta Woods Terrace becomes a public road",
    id: "terrace-road-accepted",
    label: "Public road",
    focus: { region: "phase2" },
    body: "The county accepts the road in the Augusta Woods II plat as Township Road 1275 and releases the developer's bond.",
  },
  {
    // Auditor transfers: 7560 (Apr 3), 7582 (Apr 15), 7601 (Apr 23), 7504 (May 1), 7604 (May 23).
    minYear: constructionDateToYear("2003-04-03"),
    era: "April 3 to May 23, 2003",
    title: "Five lots sell in the Augusta Woods II plat",
    id: "spring-2003-lot-sales",
    label: "Five lots sell",
    focus: { region: "phase2", addresses: ["7560 AUGUSTA WOODS TER", "7582 AUGUSTA WOODS TER", "7601 AUGUSTA WOODS TER", "7504 AUGUSTA WOODS TER", "7604 AUGUSTA WOODS TER"] },
    body: "In eight weeks Augusta Land Corporation sells the lots at 7560, 7582, 7601, 7504 and 7604 Augusta Woods Terrace. Only one of its lots in the plat is left.",
  },
  {
    minYear: constructionDateToYear("2003-07-07"),
    era: "July 7, 2003",
    title: "The developer's last lot in the Augusta Woods II plat",
    id: "last-phase2-lot",
    label: "7553 lot sold",
    focus: { region: "phase2", addresses: ["7553 AUGUSTA WOODS TER"] },
    body: "Augusta Land Corporation sells the lot at 7553 Augusta Woods Terrace to a builder. Its only unsold lots are now on Augusta Woods Court.",
  },
  {
    // Auditor transfers for all 21 Frasier Rd lots in the plat; 7494 went to a family on November 13, 2003.
    minYear: constructionDateToYear("2004-02-23"),
    era: "February 23, 2004",
    title: "The last new home on Frasier Road is sold",
    id: "frasier-buildout",
    label: "Last Frasier home",
    focus: { region: "frasier", addresses: ["7646 FRASIER RD"] },
    body: "A builder sells 7646 Frasier Road to David and Amy Sims. All 21 Frasier Road homes in the Augusta Woods plat now belong to families.",
  },
  {
    minYear: 2004.52,
    era: "July 2004",
    title: "The developer sells its last lots",
    id: "last-developer-lots",
    label: "Developer's last lots",
    focus: { region: "court", addresses: ["4802 AUGUSTA WOODS CT", "4832 AUGUSTA WOODS CT"] },
    body: "Augusta Land Corporation sells 4802 and 4832 Augusta Woods Court to a builder. It has no lots left in either plat.",
  },
  {
    minYear: constructionDateToYear("2004-12-15"),
    era: "December 15, 2004",
    title: "Augusta Woods HOA and Augusta Woods II HOA are formed",
    id: "hoa-formation",
    label: "HOAs formed",
    focus: { region: "neighborhood" },
    // Ohio filings 200436302246 and 200436302248, article FIFTH.
    body: "Augusta Land Corporation sets up a nonprofit for each plat. The first directors are Steven Smith, Jason Nichols and Patricia Turover for the Augusta Woods HOA, and John Kwasnik, David Shaver and Richard Shoaf for the Augusta Woods II HOA. The developer's John Hopfinger is statutory agent for both.",
  },
  {
    minYear: constructionDateToYear("2009-12-18"),
    era: "December 18, 2009",
    title: "Ohio cancels the Augusta Woods HOA and Augusta Woods II HOA",
    id: "hoa-cancellation",
    label: "HOAs cancelled",
    focus: { region: "neighborhood" },
    body: "Neither HOA had filed the statement of continued existence that the state requires from nonprofits.",
  },
  {
    minYear: constructionDateToYear("2011-12-15"),
    era: "December 15, 2011",
    title: "Augusta Land Corporation is dissolved",
    id: "developer-dissolution",
    label: "Developer dissolved",
    focus: { region: "neighborhood" },
    body: "The shareholders dissolve the company that developed Augusta Woods, seven years to the day after it formed the two HOAs.",
  },
  {
    minYear: constructionDateToYear("2012-11-08"),
    era: "November 2012",
    title: "Both HOAs are reinstated with new statutory agents",
    id: "hoa-reinstatement",
    label: "HOAs reinstated",
    focus: { region: "neighborhood" },
    // Ohio filings 201231301114/5 and 201232601344/5. The state indexed the second agent form under
    // the Augusta Woods HOA's number, but the form names the Augusta Woods II HOA.
    body: "The state reinstates the Augusta Woods HOA on November 8, and Steven Smith replaces John Hopfinger as its statutory agent, the person who receives its legal notices. The Augusta Woods II HOA follows on November 20 with John Kwasnik as its agent.",
  },
  {
    minYear: constructionDateToYear("2015-08-11"),
    era: "August 11, 2015",
    title: "The last empty lot receives a home permit",
    id: "last-infill-permit",
    label: "Last lot permit",
    focus: { region: "phase2", addresses: ["7572 AUGUSTA WOODS TER"] },
    body: "The township approves a new home at 7572 Augusta Woods Terrace, the last empty lot in the Augusta Woods II plat. The County Auditor records 2015 as its construction year.",
  },
  {
    minYear: constructionDateToYear("2017-11-27"),
    era: "November 27, 2017",
    title: "Ohio cancels the Augusta Woods HOA again",
    id: "phase1-hoa-cancellation",
    label: "HOA cancelled again",
    focus: { region: "phase1" },
    body: "The state cancels the Augusta Woods HOA for not filing its statement of continued existence. It is never reinstated. The Augusta Woods II HOA had renewed on October 18.",
  },
  {
    minYear: constructionDateToYear("2022-07-22"),
    era: "July 22, 2022",
    title: "Augusta Woods II HOA renews again",
    id: "phase2-hoa-renewal",
    label: "Second HOA renews",
    focus: { region: "phase2" },
    body: "The Augusta Woods II HOA files its next renewal with the state. It is the only one of the two HOAs still active.",
  },
  {
    // Ohio filing 202319805628.
    minYear: constructionDateToYear("2023-07-17"),
    era: "July 17, 2023",
    title: "Augusta Woods II HOA names a new statutory agent",
    id: "phase2-hoa-agent",
    label: "New HOA agent",
    focus: { region: "phase2" },
    body: "David Shaver of 7566 Augusta Woods Terrace replaces John Kwasnik as the HOA's statutory agent. Both were among its first directors in 2004.",
  },
  {
    // Just before the end, so the card is up on the last frame as the date eases in.
    minYear: TIMELINE_END_YEAR - 0.1,
    era: "Looking ahead",
    title: "Future: Formalize the HOA",
    id: "future-hoa",
    label: "Formalize the HOA",
    focus: { region: "court-terrace" },
    body: "Augusta Woods Court and Augusta Woods Terrace share one entrance from Africa Road, but no association covers both. The Augusta Woods HOA is cancelled, and the Augusta Woods II HOA was formed for the Terrace plat alone. A new association is needed to bring the Court and Terrace homeowners together.",
  },
  {
    id: "first-frasier-permits",
    label: "First home permits",
    minYear: timingForAddress("7522 FRASIER RD", 2000).startYear,
    era: "May 19, 2000",
    title: "The first home permits are issued on Frasier Road",
    body: "The township issues home permits for 7505, 7522, 7547 and 7579 Frasier Road. These are the earliest original house permits located for the Augusta Woods plat.",
    focus: { region: "frasier", addresses: ["7505 FRASIER RD", "7522 FRASIER RD", "7547 FRASIER RD", "7579 FRASIER RD"] },
  },
  {
    id: "lot-3871-permit",
    label: "Lot 3871 permit",
    minYear: timingForAddress("4863 AUGUSTA WOODS CT", 2000).startYear,
    era: "June 23–26, 2000",
    title: "Lot 3871 receives a home permit",
    body: "The township issues the home permit for 4863 Augusta Woods Court, Lot 3871, on June 23. The county reports the subdivision roads complete on June 26. Frasier Road home permits had been issued on May 19.",
    focus: { region: "court", addresses: ["4863 AUGUSTA WOODS CT"] },
  },
  {
    id: "7504-permit",
    label: "7504 permit",
    minYear: timingForAddress("7504 AUGUSTA WOODS TER", 2006).startYear,
    era: "December 8, 2005",
    title: "A home permit for 7504 Augusta Woods Terrace",
    body: "The township issues the original home permit for Lot 5610. A dated inspection records its foundation on February 1, 2006.",
    focus: { region: "phase2", addresses: ["7504 AUGUSTA WOODS TER"], holdSteps: 20 },
  },
  {
    id: "7504-zoning-compliance",
    label: "7504 approved",
    minYear: timingForAddress("7504 AUGUSTA WOODS TER", 2006).endYear,
    era: "October 12, 2006",
    title: "7504 receives final zoning compliance",
    body: "The township issues the final zoning certificate for 7504 Augusta Woods Terrace, two days after its site inspection passed.",
    focus: { region: "phase2", addresses: ["7504 AUGUSTA WOODS TER"] },
  },
];

export const ERA_CHAPTERS: readonly EraChapter[] = chapters.sort((a, b) => a.minYear - b.minYear);
