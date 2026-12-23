export interface GeoJsonGeometry {
  type: "Point" | "LineString" | "MultiLineString" | "Polygon" | "MultiPolygon";
  coordinates: unknown;
}

export interface GeoJsonFeature<P = Record<string, unknown>> {
  type: "Feature";
  id?: string | number;
  properties: P;
  geometry: GeoJsonGeometry | null;
}

export interface GeoJsonFeatureCollection<P = Record<string, unknown>> {
  type: "FeatureCollection";
  features: Array<GeoJsonFeature<P>>;
  metadata?: Record<string, unknown>;
}

export interface DemMetadata {
  source: string;
  rawTiff: string;
  binaryFloat32: string;
  width: number;
  height: number;
  minElevation: number;
  maxElevation: number;
  meanElevation: number;
  reliefMeters: number;
}

export interface ParcelSummary {
  objectId: number | null;
  parcelNo: string;
  subName: string;
  isAugustaWoods: boolean;
  address: string;
  yearBuilt: number | null;
  yearRemodeled: number | null;
  splitDate: number | null;
  storyHeight: number | null;
  sqft: number | null;
  basement: string | null;
  grade: string | null;
  centroidXZ: [number, number];
  ringVertexCount: number;
}

export interface SubdivisionManifest {
  project: string;
  generatedAt: string;
  boundsWgs84: {
    minLon: number;
    minLat: number;
    maxLon: number;
    maxLat: number;
  };
  centerWgs84: [number, number];
  extentMeters: {
    widthX: number;
    depthZ: number;
  };
  coordinateConvention: {
    metersPerDegLon: number;
    metersPerDegLat: number;
  };
  dem: DemMetadata;
  summary: {
    counts: Record<string, number>;
    detectedParcelPropertyKeys: string[];
    augustaWoodsYearBuiltHistogram: Record<string, number>;
  };
  subdivisions: Array<{
    objectId: number | null;
    name: string;
    recordedDate: number | null;
    lotCount: number | null;
    centroidXZ: [number, number];
  }>;
  parcels: ParcelSummary[];
}

export interface ParcelProperties {
  OBJECTID?: number;
  PARCEL_NO?: string;
  SUB_NAME?: string;
  OWNER1?: string;
  OWNER2?: string;
  ADDR1?: string;
  YRBUILT?: number;
  YRREMOD?: number;
  SPLITDATE?: number;
  STORYHGT?: number;
  SQFT?: number;
  ACRES?: number;
  SALE_DATE?: number;
  SALE_AMNT?: number;
  BASEMENT?: string;
  GRADE?: string;
  SHAPE_Area?: number;
}

export interface OwnershipTransfer {
  date: string; // YYYY-MM-DD
  year: number; // Fractional calendar year for timeline matching
  owner: string; // Official deeded owner name from Delaware County Auditor
  type: string;
  amount: number;
}

export interface OwnershipHistoryFile {
  source: string;
  generatedAt: string;
  parcelCount: number;
  transferCount: number;
  parcels: Record<string, OwnershipTransfer[]>;
}

export interface AddressProperties {
  OBJECTID?: number;
  ADDR_NUM?: string | number;
  LSN?: string;
  STR_NAME?: string;
  STR_TYPE?: string;
  SUB_NAME?: string;
  PARCEL_NO?: string;
}

export interface StreetProperties {
  OBJECTID?: number;
  LSN?: string;
  STR_NAME?: string;
  STR_TYPE?: string;
  LANES?: number;
}

export interface BuildingProperties {
  OBJECTID?: number;
  outline_id?: string | number;
  SHAPE_Area?: number;
}

export interface JoinedBuilding {
  id: number;
  ring: Array<[number, number]>;
  centroidXZ: [number, number];
  baseElevation: number;
  yearBuilt: number;
  storyHeight: number;
  sqft: number | null;
  lotAcres: number | null;
  lotAcresSource: "deeded" | "gis" | null;
  currentOwner: string;
  ownershipHistory: OwnershipTransfer[];
  basement: string;
  address: string;
  streetNumber: string;
  parcelNo: string;
  subName: string;
  isAugustaWoods: boolean;
  phase: 0 | 1 | 2;
}

export interface DevelopmentZone {
  id: string;
  label: string;
  colorHex: string;
  rgb: [number, number, number];
  centroidXZ: [number, number];
  elevationY: number;
  isAugustaWoods: boolean;
  isCorridor?: boolean;
  startYear: number;
  endYear: number;
}

export interface StreetLabelAnchor {
  id: string;
  name: string;
  posXZ: [number, number];
  elevationY: number;
  isAugustaWoods: boolean;
  isAfricaRd: boolean;
  startYear: number;
}

export interface DemSampler {
  width: number;
  height: number;
  widthMeters: number;
  depthMeters: number;
  minElevation: number;
  maxElevation: number;
  reliefMeters: number;
  data: Float32Array;
  sampleRelativeY: (x: number, z: number) => number;
  sampleAbsoluteElevation: (x: number, z: number) => number;
}

export interface SpatialMask {
  width: number;
  height: number;
  data: Uint8Array; // RGBA: R=Phase1 without 4914, G=Phase2, B=RoadCorridor, A=ContextDeveloped
  zoneColorData: Uint8Array; // RGBA: RGB=landowner or development color, A=coverage (0 on open roads)
  /** Recolor zoneColorData for the owners at `year`; true if anything changed. */
  paintOwners: (year: number) => boolean;
  sample: (x: number, z: number) => {
    phase1: number;
    phase2: number;
    road: number;
    context: number;
    /** 1 on 4914 Augusta Woods Ct; see EXEMPT_LOT. */
    exempt: number;
  };
}

import type { ElevationCollection } from "../data/elevationsLoader";

/** Fitted crowns in scene meters. Zero denotes no 2006 observation or no known loss. */
export type CanopyRecord = [
  x: number, z: number, height2006: number, height: number, radius: number,
  start: number, end: number, form: 0 | 1 | 2,
];

export interface SpatialDataset {
  canopy: CanopyRecord[];
  manifest: SubdivisionManifest;
  dem: DemSampler;
  mask: SpatialMask;
  subdivisions: GeoJsonFeatureCollection<Record<string, unknown>>;
  parcels: GeoJsonFeatureCollection<ParcelProperties>;
  streets: GeoJsonFeatureCollection<StreetProperties>;
  buildings: JoinedBuilding[];
  developmentZones: DevelopmentZone[];
  streetLabels: StreetLabelAnchor[];
  augustaWoodsBuiltTotal: number;
  elevations: ElevationCollection;
}
