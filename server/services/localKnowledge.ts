import type { KnowledgeArticle } from '../../shared/types.ts';

export const VERIFIED_KNOWLEDGE_BASE: KnowledgeArticle[] = [
  {
    id: 'flood-preparedness',
    category: 'FLOOD',
    title: 'Riverine & Flash Flood Preparedness (Brahmaputra & Barak Basins)',
    summary:
      'Flooding in Assam develops rapidly from combined local cloudbursts, upstream tributary surges (Subansiri, Manas, Jia Bharali, Kopili, Barak), and embankment overtopping.',
    keyPoints: [
      'Keep important documents, dry rations, drinking water, torchlight, and essential medicines in waterproof bags.',
      'Never walk or drive through moving floodwater; 15 cm of fast water can sweep a person off their feet.',
      'Move livestock and family members to designated high-ground relief camps before roads cut off.',
      'Switch off main electrical breakers if water approaches household wiring.',
      'Verify official evacuation notices with ASDMA (1070) or District Emergency Operations Centres (1077).',
    ],
    sourceAttribution: 'NDMA & ASDMA Public Flood Safety Guidelines (Static Verified Reference)',
  },
  {
    id: 'landslide-preparedness',
    category: 'LANDSLIDE',
    title: 'Hill-Slope Landslide & Mudflow Readiness (Dima Hasao, Karbi Hills, Guwahati Hills)',
    summary:
      'Prolonged 72-hour antecedent rainfall saturates weathered Tertiary shales and fractured granite slopes, reducing shear strength even after heavy rain stops.',
    keyPoints: [
      'Watch for new cracks in walls/floors, tilting utility poles, jammed doors, or sudden muddy water seepage on slopes.',
      'Listen for unusual rumbling or cracking tree roots near steep cut slopes and railway/highway embankments.',
      'Evacuate uphill or sideways out of a debris-flow path immediately rather than sheltering in ground-floor rooms beside unstable cuttings.',
      'Keep emergency contacts (112 / 1070) accessible because landslides frequently disrupt power and road corridors.',
    ],
    sourceAttribution: 'NDMA Landslide Risk Management Guidelines & GSI Reference Principles',
  },
  {
    id: 'warning-signs',
    category: 'WARNING_SIGNS',
    title: 'How to Read GeoGuardian Decision-Support Indices Honestly',
    summary:
      'GeoGuardian Nexus X computes transparent provisional hazard indices (0–100) from Open-Meteo rainfall, GloFAS modelled discharge, and Copernicus DEM slope/elevation.',
    keyPoints: [
      'Modelled Discharge (GloFAS) represents gridded hydrological routing (~5 km grid) — it is NOT a physical CWC river gauge reading.',
      'Landslide Susceptibility measures terrain predisposition combined with 24h/72h rain — it cannot predict exact failure timing or slope volume.',
      'Official CWC Danger Level warnings and IMD Red/Orange Alerts always supersede any modelled decision-support score.',
    ],
    sourceAttribution: 'GeoGuardian Nexus X Scientific Methodology',
  },
  {
    id: 'severe-weather-lightning',
    category: 'SEVERE_WEATHER',
    title: 'Pre-Monsoon Squalls, Thunderstorms & Lightning Safety',
    summary:
      'Bordoisila pre-monsoon storms and severe monsoon convective cells in Assam bring sudden gusts and cloud-to-ground lightning.',
    keyPoints: [
      'Seek shelter inside a sturdy enclosed building or hard-top vehicle when thunder is heard.',
      'Avoid standing under tall isolated trees, near metal fences, or in open paddy fields and boat ferries.',
      'Follow the 30-30 rule: stay indoors for 30 minutes after the last thunderclap.',
    ],
    sourceAttribution: 'IMD / NDMA Lightning & Squall Safety Advisory',
  },
  {
    id: 'first-aid-hygiene',
    category: 'FIRST_AID',
    title: 'Post-Flood Waterborne Disease Prevention & Basic First Aid',
    summary:
      'Floodwaters frequently contaminate shallow tube wells and expose cuts to waterborne pathogens.',
    keyPoints: [
      'Boil drinking water for at least 1 minute or use verified chlorine tablets before consumption.',
      'Clean minor wounds immediately with clean water and antiseptic; seek medical help via 108 if fever or infection develops.',
      'Watch out for displaced snakes in flooded rooms and debris.',
    ],
    sourceAttribution: 'NHM Assam / NDMA Public Health Flood Guidance',
  },
  {
    id: 'glossary-hydrology',
    category: 'GLOSSARY',
    title: 'Hydrological & Geospatial Glossary',
    summary: 'Plain-language definitions of scientific telemetry displayed in the HUD.',
    keyPoints: [
      'Cumecs (m³/s): Cubic metres of water flowing past a river cross-section every second.',
      '72h Antecedent Rain: Total rain over the past 3 days that saturates soil before new storms arrive.',
      'Copernicus DEM: Global 30m/90m Digital Elevation Model used to map floodplain elevation and slope angles.',
      'Confidence Level: High when live Weather + Flood + DEM feeds are fresh; Degraded/Low when cached fallbacks are active.',
    ],
    sourceAttribution: 'WMO / Open-Meteo / Copernicus Documentation',
  },
];

export function searchLocalKnowledge(query: string, category?: string): KnowledgeArticle[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return VERIFIED_KNOWLEDGE_BASE.filter((art) => {
    if (category && category !== 'ALL' && art.category !== category) {
      return false;
    }
    if (tokens.length === 0) return true;
    const corpus = `${art.title} ${art.summary} ${art.keyPoints.join(' ')}`.toLowerCase();
    return tokens.every((t) => corpus.includes(t));
  });
}
