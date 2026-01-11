# Singularity Structural Analysis Refactor: Complete Agent Instructions

## Overview

This refactor changes how the system detects and represents problem structure. The core insight: **shape is determined by peak relationships first, everything else is a modifier pattern**. Additionally, **minority voices (dissent) must be surfaced as first-class structural features**, not buried as low-support noise.

---

## Part 1: Philosophy & Design Principles

Before making changes, understand these principles:

1. **Peaks are claims with >50% support ratio** (not top 30% percentile). This scales correctly: 3 models = 2+ supporters, 6 models = 4+ supporters.

2. **Primary shape is determined by how peaks relate to each other**:
   - No peaks or very few hills → SPARSE
   - Single peak or peaks that support each other → CONVERGENT
   - Peaks that conflict → FORKED
   - Peaks that trade off → CONSTRAINED
   - Peaks that are unconnected → PARALLEL

3. **Secondary patterns overlay on any primary shape**:
   - CHALLENGED: Floor attacks peak
   - KEYSTONE: Peak with cascade risk
   - CHAIN: Sequential dependencies (only if >2 steps)
   - FRAGILE: Peak rests on weak foundation
   - CONDITIONAL: Context-dependent branches
   - ORPHANED: Peak with no connections
   - DISSENT: Low-support claims with high insight potential (CRITICAL)

4. **DISSENT is the most important secondary pattern** because:
   - Consensus is often what the user already knows
   - Minority voices contain the actual insight
   - The system should never assume consensus is correct without surfacing its challengers

5. **Flow shows the dominant structure. Friction ALWAYS shows what challenges it.**

---

## Part 2: Type Definitions

### File: `shared/contract.ts`

Add these new types. Do not remove existing types yet (backwards compatibility).

```typescript
// ═══════════════════════════════════════════════════════════════════════════
// NEW COMPOSITE SHAPE TYPES
// ═══════════════════════════════════════════════════════════════════════════

export type PrimaryShape = 'convergent' | 'forked' | 'parallel' | 'constrained' | 'sparse';

export type SecondaryPatternType = 
  | 'challenged'
  | 'keystone'
  | 'chain'
  | 'fragile'
  | 'conditional'
  | 'orphaned'
  | 'dissent';

export interface SecondaryPattern {
  type: SecondaryPatternType;
  severity: 'high' | 'medium' | 'low';
  data: ChallengedPatternData | KeystonePatternData | ChainPatternData | 
        FragilePatternData | ConditionalPatternData | OrphanedPatternData | DissentPatternData;
}

export interface ChallengedPatternData {
  challenges: Array<{
    challenger: { id: string; label: string; supportRatio: number };
    target: { id: string; label: string; supportRatio: number };
  }>;
}

export interface KeystonePatternData {
  keystone: { id: string; label: string; supportRatio: number };
  dependents: string[];
  cascadeSize: number;
}

export interface ChainPatternData {
  chain: string[];
  length: number;
  weakLinks: string[];
}

export interface FragilePatternData {
  fragilities: Array<{
    peak: { id: string; label: string };
    weakFoundation: { id: string; label: string; supportRatio: number };
  }>;
}

export interface ConditionalPatternData {
  conditions: Array<{ id: string; label: string; branches: string[] }>;
}

export interface OrphanedPatternData {
  orphans: Array<{ id: string; label: string; supportRatio: number; reason: string }>;
}

export interface DissentPatternData {
  voices: Array<{
    id: string;
    label: string;
    text: string;
    supportRatio: number;
    insightType: 'leverage_inversion' | 'explicit_challenger' | 'unique_perspective' | 'edge_case';
    targets?: string[];
    insightScore: number;
  }>;
  strongestVoice: {
    id: string;
    label: string;
    text: string;
    supportRatio: number;
    whyItMatters: string;
  } | null;
  suppressedDimensions: string[];
}

export interface PeakAnalysis {
  peaks: EnrichedClaim[];
  hills: EnrichedClaim[];
  floor: EnrichedClaim[];
  peakIds: Set<string>;
  peakConflicts: Edge[];
  peakTradeoffs: Edge[];
  peakSupports: Edge[];
  peakUnconnected: boolean;
}

export interface CompositeShape {
  primary: PrimaryShape;
  primaryConfidence: number;
  patterns: SecondaryPattern[];
  peaks: Array<{ id: string; label: string; supportRatio: number }>;
  peakRelationship: 'conflicting' | 'trading-off' | 'supporting' | 'independent' | 'none';
  evidence: string[];
  transferQuestion: string;
  // For backwards compatibility with existing shape data builders
  legacyPattern: ProblemStructure['primaryPattern'];
}
```

Also add `compositeShape` to the existing `ProblemStructure` interface:

```typescript
// In the existing ProblemStructure interface, add:
export interface ProblemStructure {
  // ... existing fields ...
  compositeShape?: CompositeShape; // NEW
}
```

---

## Part 3: Changes to `prompt-methods.ts`

### Step 3.1: Add Constants at the Top

After the existing debug constants, add:

```typescript
// ═══════════════════════════════════════════════════════════════════════════
// PEAK-FIRST DETECTION CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════

const PEAK_THRESHOLD = 0.5;      // >50% support = peak (this is a ratio, scales with model count)
const HILL_THRESHOLD = 0.25;    // 25-50% = hill
const MIN_PEAK_SUPPORTERS = 2;  // At least 2 models must agree for a peak (handles 2-model edge case)
const MIN_CHAIN_LENGTH = 3;     // Chains must be >2 steps to be significant
```

### Step 3.2: Add Peak Analysis Function

Add this function before `determineShapeSparseAware`:

```typescript
// ═══════════════════════════════════════════════════════════════════════════
// PEAK-FIRST SHAPE DETECTION
// ═══════════════════════════════════════════════════════════════════════════

const isPeakClaim = (claim: EnrichedClaim): boolean => {
  return claim.supportRatio > PEAK_THRESHOLD && 
         claim.supporters.length >= MIN_PEAK_SUPPORTERS;
};

const analyzePeaks = (
  claims: EnrichedClaim[],
  edges: Edge[]
): PeakAnalysis => {
  const peaks = claims.filter(c => isPeakClaim(c));
  const hills = claims.filter(c => 
    c.supportRatio > HILL_THRESHOLD && 
    c.supportRatio <= PEAK_THRESHOLD
  );
  const floor = claims.filter(c => c.supportRatio <= HILL_THRESHOLD);
  
  const peakIds = new Set(peaks.map(p => p.id));
  
  // Edges between peaks only
  const peakEdges = edges.filter(e => peakIds.has(e.from) && peakIds.has(e.to));
  const peakConflicts = peakEdges.filter(e => e.type === 'conflicts');
  const peakTradeoffs = peakEdges.filter(e => e.type === 'tradeoff');
  const peakSupports = peakEdges.filter(e => 
    e.type === 'supports' || e.type === 'prerequisite'
  );
  
  // Check if peaks are unconnected to each other
  const peakUnconnected = peaks.length > 1 && peakEdges.length === 0;
  
  return {
    peaks,
    hills,
    floor,
    peakIds,
    peakConflicts,
    peakTradeoffs,
    peakSupports,
    peakUnconnected
  };
};
```

### Step 3.3: Add Primary Shape Detection

```typescript
const detectPrimaryShape = (
  peakAnalysis: PeakAnalysis,
  claims: EnrichedClaim[]
): { primary: PrimaryShape; confidence: number; evidence: string[] } => {
  const { peaks, hills, peakConflicts, peakTradeoffs, peakSupports, peakUnconnected } = peakAnalysis;
  
  // SPARSE: No peaks and fewer than 3 hills
  if (peaks.length === 0 && hills.length < 3) {
    return {
      primary: 'sparse',
      confidence: 0.9,
      evidence: [
        `No claims with >50% support`,
        `Only ${hills.length} claim(s) in contested range`,
        `Insufficient signal to determine structure`
      ]
    };
  }
  
  // Single peak or all peaks support each other → CONVERGENT
  if (peaks.length <= 1 || 
      (peaks.length > 1 && peakConflicts.length === 0 && peakTradeoffs.length === 0 && peakSupports.length > 0)) {
    const avgSupport = peaks.length > 0 
      ? peaks.reduce((s, p) => s + p.supportRatio, 0) / peaks.length 
      : 0;
    return {
      primary: 'convergent',
      confidence: Math.min(0.9, 0.5 + avgSupport * 0.4),
      evidence: [
        peaks.length === 1 
          ? `Single dominant position: "${peaks[0].label}" (${(peaks[0].supportRatio * 100).toFixed(0)}%)`
          : `${peaks.length} aligned peaks with mutual support`,
        peakSupports.length > 0 ? `${peakSupports.length} reinforcing connection(s) between peaks` : '',
      ].filter(Boolean) as string[]
    };
  }
  
  // Peaks conflict with each other → FORKED
  if (peakConflicts.length > 0) {
    const symmetricConflicts = peakConflicts.filter(e => {
      const a = peaks.find(p => p.id === e.from);
      const b = peaks.find(p => p.id === e.to);
      return a && b && Math.abs(a.supportRatio - b.supportRatio) < 0.15;
    });
    
    return {
      primary: 'forked',
      confidence: 0.85,
      evidence: [
        `${peakConflicts.length} conflict(s) between high-support positions`,
        symmetricConflicts.length > 0 
          ? `${symmetricConflicts.length} symmetric (evenly matched) conflict(s)`
          : `Asymmetric conflict—one position dominates`,
        `This is a genuine fork, not noise`
      ]
    };
  }
  
  // Peaks trade off against each other → CONSTRAINED
  if (peakTradeoffs.length > 0) {
    return {
      primary: 'constrained',
      confidence: 0.8,
      evidence: [
        `${peakTradeoffs.length} tradeoff(s) between high-support positions`,
        `Cannot optimize for all simultaneously`,
        `Choice requires sacrifice`
      ]
    };
  }
  
  // Peaks exist but aren't connected → PARALLEL
  if (peakUnconnected) {
    return {
      primary: 'parallel',
      confidence: 0.75,
      evidence: [
        `${peaks.length} independent high-support positions`,
        `No direct relationships between peaks`,
        `May represent different dimensions of the problem`
      ]
    };
  }
  
  // Fallback: multiple peaks with some connections but no conflicts/tradeoffs
  return {
    primary: 'convergent',
    confidence: 0.6,
    evidence: [
      `${peaks.length} peaks with mixed relationships`,
      `No major conflicts detected`,
      `Defaulting to convergent with lower confidence`
    ]
  };
};
```

### Step 3.4: Add Dissent Pattern Detection (CRITICAL)

This is the most important secondary pattern. Add this function:

```typescript
const detectDissentPattern = (
  claims: EnrichedClaim[],
  edges: Edge[],
  peakIds: Set<string>,
  peaks: EnrichedClaim[]
): SecondaryPattern | null => {
  
  const dissentVoices: DissentPatternData['voices'] = [];
  
  // ─────────────────────────────────────────────────────────────────────────
  // 1. LEVERAGE INVERSIONS: Low support, high structural importance
  // ─────────────────────────────────────────────────────────────────────────
  const leverageInversions = claims.filter(c => c.isLeverageInversion);
  
  for (const claim of leverageInversions) {
    const targets = edges
      .filter(e => e.from === claim.id && (e.type === 'prerequisite' || e.type === 'supports'))
      .map(e => e.to)
      .filter(id => peakIds.has(id));
    
    dissentVoices.push({
      id: claim.id,
      label: claim.label,
      text: claim.text,
      supportRatio: claim.supportRatio,
      insightType: 'leverage_inversion',
      targets,
      insightScore: claim.leverage * (1 - claim.supportRatio) * 2
    });
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // 2. EXPLICIT CHALLENGERS: Role = challenger, attacks peaks
  // ─────────────────────────────────────────────────────────────────────────
  const challengers = claims.filter(c => 
    c.role === 'challenger' || 
    (c.challenges && peakIds.has(c.challenges))
  );
  
  for (const claim of challengers) {
    if (dissentVoices.some(v => v.id === claim.id)) continue;
    
    const targets = claim.challenges ? [claim.challenges] : 
      edges
        .filter(e => e.from === claim.id && e.type === 'conflicts' && peakIds.has(e.to))
        .map(e => e.to);
    
    dissentVoices.push({
      id: claim.id,
      label: claim.label,
      text: claim.text,
      supportRatio: claim.supportRatio,
      insightType: 'explicit_challenger',
      targets,
      insightScore: targets.length * (1 - claim.supportRatio) * 1.5
    });
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // 3. UNIQUE PERSPECTIVES: Claims from models that don't support any peak
  // ─────────────────────────────────────────────────────────────────────────
  const peakSupporters = new Set(peaks.flatMap(p => p.supporters));
  const outsiderModels = new Set<number>();
  
  claims.forEach(c => {
    c.supporters.forEach(s => {
      if (!peakSupporters.has(s)) outsiderModels.add(s);
    });
  });
  
  if (outsiderModels.size > 0) {
    const outsiderClaims = claims.filter(c => {
      const outsiderSupport = c.supporters.filter(s => outsiderModels.has(s)).length;
      return outsiderSupport > c.supporters.length * 0.5 && !peakIds.has(c.id);
    });
    
    for (const claim of outsiderClaims) {
      if (dissentVoices.some(v => v.id === claim.id)) continue;
      
      dissentVoices.push({
        id: claim.id,
        label: claim.label,
        text: claim.text,
        supportRatio: claim.supportRatio,
        insightType: 'unique_perspective',
        targets: [],
        insightScore: claim.supporters.length * 0.5
      });
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // 4. EDGE CASES: Conditional claims with low support
  // ─────────────────────────────────────────────────────────────────────────
  const edgeCases = claims.filter(c => 
    c.type === 'conditional' && 
    c.supportRatio < 0.4 &&
    !dissentVoices.some(v => v.id === c.id)
  );
  
  for (const claim of edgeCases) {
    dissentVoices.push({
      id: claim.id,
      label: claim.label,
      text: claim.text,
      supportRatio: claim.supportRatio,
      insightType: 'edge_case',
      targets: [],
      insightScore: 0.3
    });
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // RANK AND SELECT
  // ─────────────────────────────────────────────────────────────────────────
  
  if (dissentVoices.length === 0) return null;
  
  const rankedVoices = [...dissentVoices].sort((a, b) => b.insightScore - a.insightScore);
  
  // Identify suppressed dimensions
  const peakTypes = new Set(peaks.map(p => p.type));
  const minorityOnlyTypes = [...new Set(rankedVoices.map(v => {
    const claim = claims.find(c => c.id === v.id);
    return claim?.type;
  }))].filter(t => t && !peakTypes.has(t));
  
  const strongestVoice = rankedVoices[0];
  const strongestClaim = claims.find(c => c.id === strongestVoice.id);
  
  return {
    type: 'dissent',
    severity: rankedVoices.length > 3 ? 'high' : rankedVoices.length > 1 ? 'medium' : 'low',
    data: {
      voices: rankedVoices.slice(0, 5),
      strongestVoice: strongestClaim ? {
        id: strongestVoice.id,
        label: strongestVoice.label,
        text: strongestVoice.text,
        supportRatio: strongestVoice.supportRatio,
        whyItMatters: generateWhyItMatters(strongestVoice, peaks)
      } : null,
      suppressedDimensions: minorityOnlyTypes as string[]
    } as DissentPatternData
  };
};

const generateWhyItMatters = (
  voice: DissentPatternData['voices'][0],
  peaks: EnrichedClaim[]
): string => {
  switch (voice.insightType) {
    case 'leverage_inversion':
      return `Low support but high structural importance—if "${voice.label}" is right, it reshapes the entire answer.`;
    
    case 'explicit_challenger':
      const targetLabels = voice.targets?.map(t => peaks.find(p => p.id === t)?.label).filter(Boolean);
      return targetLabels && targetLabels.length > 0
        ? `Directly challenges "${targetLabels[0]}"—the consensus may be missing something.`
        : `Explicitly contests the dominant view.`;
    
    case 'unique_perspective':
      return `Comes from model(s) that don't support any consensus position—a genuinely different angle.`;
    
    case 'edge_case':
      return `Conditional insight that may apply to your specific situation.`;
    
    default:
      return `Minority position that warrants consideration.`;
  }
};
```

### Step 3.5: Add Other Secondary Pattern Detectors

```typescript
const detectChallengedPattern = (
  peakAnalysis: PeakAnalysis,
  claims: EnrichedClaim[],
  edges: Edge[]
): SecondaryPattern | null => {
  const { peakIds, floor } = peakAnalysis;
  const floorIds = new Set(floor.map(f => f.id));
  
  const challengeEdges = edges.filter(e => 
    e.type === 'conflicts' && 
    floorIds.has(e.from) && 
    peakIds.has(e.to)
  );
  
  if (challengeEdges.length === 0) return null;
  
  const challenges = challengeEdges.map(e => ({
    challenger: (() => {
      const c = claims.find(c => c.id === e.from)!;
      return { id: c.id, label: c.label, supportRatio: c.supportRatio };
    })(),
    target: (() => {
      const c = claims.find(c => c.id === e.to)!;
      return { id: c.id, label: c.label, supportRatio: c.supportRatio };
    })()
  }));
  
  return {
    type: 'challenged',
    severity: challenges.length > 2 ? 'high' : challenges.length > 1 ? 'medium' : 'low',
    data: { challenges } as ChallengedPatternData
  };
};

const detectKeystonePattern = (
  peaks: EnrichedClaim[],
  edges: Edge[],
  cascadeRisks: CascadeRisk[]
): SecondaryPattern | null => {
  for (const peak of peaks) {
    const outgoingPrereqs = edges.filter(e => 
      e.from === peak.id && e.type === 'prerequisite'
    );
    
    if (outgoingPrereqs.length >= 2) {
      const cascade = cascadeRisks.find(r => r.sourceId === peak.id);
      const cascadeSize = cascade?.dependentIds.length || outgoingPrereqs.length;
      
      return {
        type: 'keystone',
        severity: cascadeSize > 3 ? 'high' : cascadeSize > 1 ? 'medium' : 'low',
        data: {
          keystone: { id: peak.id, label: peak.label, supportRatio: peak.supportRatio },
          dependents: outgoingPrereqs.map(e => e.to),
          cascadeSize
        } as KeystonePatternData
      };
    }
  }
  return null;
};

const detectChainPattern = (
  graph: GraphAnalysis,
  claims: EnrichedClaim[]
): SecondaryPattern | null => {
  if (graph.longestChain.length < MIN_CHAIN_LENGTH) return null;
  
  const chainClaims = graph.longestChain.map(id => claims.find(c => c.id === id)!).filter(Boolean);
  const weakLinks = chainClaims
    .filter(c => c.supportRatio < HILL_THRESHOLD)
    .map(c => c.id);
  
  return {
    type: 'chain',
    severity: weakLinks.length > 1 ? 'high' : weakLinks.length > 0 ? 'medium' : 'low',
    data: {
      chain: graph.longestChain,
      length: graph.longestChain.length,
      weakLinks
    } as ChainPatternData
  };
};

const detectFragilePattern = (
  peakAnalysis: PeakAnalysis,
  claims: EnrichedClaim[],
  edges: Edge[]
): SecondaryPattern | null => {
  const { peaks } = peakAnalysis;
  const fragilities: FragilePatternData['fragilities'] = [];
  
  for (const peak of peaks) {
    const incomingPrereqs = edges.filter(e => 
      e.to === peak.id && e.type === 'prerequisite'
    );
    
    for (const prereq of incomingPrereqs) {
      const foundation = claims.find(c => c.id === prereq.from);
      if (foundation && foundation.supportRatio <= HILL_THRESHOLD) {
        fragilities.push({
          peak: { id: peak.id, label: peak.label },
          weakFoundation: { 
            id: foundation.id, 
            label: foundation.label, 
            supportRatio: foundation.supportRatio 
          }
        });
      }
    }
  }
  
  if (fragilities.length === 0) return null;
  
  return {
    type: 'fragile',
    severity: fragilities.length > 2 ? 'high' : fragilities.length > 1 ? 'medium' : 'low',
    data: { fragilities } as FragilePatternData
  };
};

const detectConditionalPattern = (
  claims: EnrichedClaim[],
  edges: Edge[]
): SecondaryPattern | null => {
  const conditionalClaims = claims.filter(c => c.type === 'conditional');
  
  const conditions = conditionalClaims.map(c => {
    const branches = edges
      .filter(e => e.from === c.id && e.type === 'prerequisite')
      .map(e => e.to);
    return { id: c.id, label: c.label, branches };
  }).filter(c => c.branches.length > 0);
  
  if (conditions.length === 0) return null;
  
  return {
    type: 'conditional',
    severity: conditions.length > 2 ? 'high' : 'medium',
    data: { conditions } as ConditionalPatternData
  };
};

const detectOrphanedPattern = (
  peaks: EnrichedClaim[],
  edges: Edge[]
): SecondaryPattern | null => {
  const isolatedPeaks = peaks.filter(p => {
    const hasEdge = edges.some(e => e.from === p.id || e.to === p.id);
    return !hasEdge;
  });
  
  if (isolatedPeaks.length === 0) return null;
  
  return {
    type: 'orphaned',
    severity: isolatedPeaks.length > 1 ? 'high' : 'medium',
    data: {
      orphans: isolatedPeaks.map(p => ({
        id: p.id,
        label: p.label,
        supportRatio: p.supportRatio,
        reason: 'High support but no structural connections'
      }))
    } as OrphanedPatternData
  };
};
```

### Step 3.6: Add Secondary Pattern Aggregator

```typescript
const detectSecondaryPatterns = (
  peakAnalysis: PeakAnalysis,
  claims: EnrichedClaim[],
  edges: Edge[],
  graph: GraphAnalysis,
  cascadeRisks: CascadeRisk[]
): SecondaryPattern[] => {
  const patterns: SecondaryPattern[] = [];
  
  // 1. DISSENT - Most important, always check first
  const dissent = detectDissentPattern(claims, edges, peakAnalysis.peakIds, peakAnalysis.peaks);
  if (dissent) patterns.push(dissent);
  
  // 2. FRAGILE - Consensus on shaky ground
  const fragile = detectFragilePattern(peakAnalysis, claims, edges);
  if (fragile) patterns.push(fragile);
  
  // 3. KEYSTONE - Single point of failure
  const keystone = detectKeystonePattern(peakAnalysis.peaks, edges, cascadeRisks);
  if (keystone) patterns.push(keystone);
  
  // 4. CHAIN - Sequential dependencies (only if significant)
  const chain = detectChainPattern(graph, claims);
  if (chain) patterns.push(chain);
  
  // 5. CONDITIONAL - Context-dependent answers
  const conditional = detectConditionalPattern(claims, edges);
  if (conditional) patterns.push(conditional);
  
  // 6. ORPHANED - Disconnected peaks (structural anomaly)
  const orphaned = detectOrphanedPattern(peakAnalysis.peaks, edges);
  if (orphaned) patterns.push(orphaned);
  
  // 7. CHALLENGED - Only if not already covered by dissent
  if (!dissent) {
    const challenged = detectChallengedPattern(peakAnalysis, claims, edges);
    if (challenged) patterns.push(challenged);
  }
  
  return patterns;
};
```

### Step 3.7: Add Legacy Pattern Mapper

```typescript
const mapToLegacyPattern = (
  primary: PrimaryShape,
  patterns: SecondaryPattern[],
  graph: GraphAnalysis
): ProblemStructure['primaryPattern'] => {
  switch (primary) {
    case 'sparse':
      return 'exploratory';
      
    case 'convergent':
      if (patterns.some(p => p.type === 'keystone')) {
        return 'keystone';
      }
      if (patterns.some(p => p.type === 'chain' && (p.data as ChainPatternData).length >= 4)) {
        return 'linear';
      }
      return 'settled';
      
    case 'forked':
      return 'contested';
      
    case 'parallel':
      return 'dimensional';
      
    case 'constrained':
      return 'tradeoff';
      
    default:
      return 'exploratory';
  }
};
```

### Step 3.8: Add Transfer Question Generator

```typescript
const generateTransferQuestion = (
  primary: PrimaryShape,
  patterns: SecondaryPattern[],
  peaks: EnrichedClaim[]
): string => {
  const dissentPattern = patterns.find(p => p.type === 'dissent');
  
  switch (primary) {
    case 'convergent':
      if (dissentPattern) {
        const dissent = dissentPattern.data as DissentPatternData;
        if (dissent.strongestVoice) {
          return `The consensus may be missing something. Is "${dissent.strongestVoice.label}" onto something the majority missed?`;
        }
      }
      return "For the consensus to hold, what assumption must be true? Is it true in your situation?";
      
    case 'forked':
      const peakLabels = peaks.slice(0, 2).map(p => `"${p.label}"`).join(' vs ');
      return `Two valid paths exist: ${peakLabels}. Which constraint matters more to you?`;
      
    case 'parallel':
      return "Which dimension is most relevant to your situation?";
      
    case 'constrained':
      return "What are you optimizing for? You cannot maximize both.";
      
    case 'sparse':
      return "What specific question would collapse this ambiguity?";
      
    default:
      return "What would help you navigate this?";
  }
};
```

### Step 3.9: Add Main Composite Shape Detector

```typescript
const detectCompositeShape = (
  claims: EnrichedClaim[],
  edges: Edge[],
  graph: GraphAnalysis,
  cascadeRisks: CascadeRisk[],
  ratios: CoreRatios,
  signalStrength: number
): CompositeShape => {
  
  // Step 1: Analyze peak structure
  const peakAnalysis = analyzePeaks(claims, edges);
  
  // Step 2: Determine primary shape from peaks
  const { primary, confidence: primaryConfidence, evidence } = detectPrimaryShape(peakAnalysis, claims);
  
  // Step 3: Detect secondary patterns
  const patterns = detectSecondaryPatterns(
    peakAnalysis, 
    claims, 
    edges, 
    graph, 
    cascadeRisks
  );
  
  // Step 4: Determine peak relationship for display
  let peakRelationship: CompositeShape['peakRelationship'] = 'none';
  if (peakAnalysis.peaks.length > 1) {
    if (peakAnalysis.peakConflicts.length > 0) peakRelationship = 'conflicting';
    else if (peakAnalysis.peakTradeoffs.length > 0) peakRelationship = 'trading-off';
    else if (peakAnalysis.peakSupports.length > 0) peakRelationship = 'supporting';
    else if (peakAnalysis.peakUnconnected) peakRelationship = 'independent';
  }
  
  // Step 5: Map to legacy pattern for backwards compatibility
  const legacyPattern = mapToLegacyPattern(primary, patterns, graph);
  
  // Step 6: Generate transfer question
  const transferQuestion = generateTransferQuestion(primary, patterns, peakAnalysis.peaks);
  
  // Step 7: Build pattern-based evidence
  const patternEvidence = patterns.map(p => {
    switch (p.type) {
      case 'dissent':
        return `⚡ Minority voice detected with potential insight`;
      case 'challenged':
        return `⚠️ Dominant position under challenge from ${(p.data as ChallengedPatternData).challenges.length} minority view(s)`;
      case 'keystone':
        return `🔑 Structure depends on keystone: "${(p.data as KeystonePatternData).keystone.label}"`;
      case 'chain':
        return `⛓️ Sequential chain detected (${(p.data as ChainPatternData).length} steps)`;
      case 'fragile':
        return `🧊 ${(p.data as FragilePatternData).fragilities.length} peak(s) rest on weak foundations`;
      case 'conditional':
        return `🔀 Answer branches based on ${(p.data as ConditionalPatternData).conditions.length} condition(s)`;
      case 'orphaned':
        return `🏝️ ${(p.data as OrphanedPatternData).orphans.length} high-support claim(s) are isolated`;
      default:
        return null;
    }
  }).filter(Boolean) as string[];
  
  return {
    primary,
    primaryConfidence,
    patterns,
    peaks: peakAnalysis.peaks.map(p => ({ 
      id: p.id, 
      label: p.label, 
      supportRatio: p.supportRatio 
    })),
    peakRelationship,
    evidence: [...evidence, ...patternEvidence],
    transferQuestion,
    legacyPattern
  };
};
```

### Step 3.10: Update the Main Orchestrator

In `computeStructuralAnalysis`, **replace** the shape computation section (around Step 10) with:

```typescript
  // Step 10: NEW - Composite shape detection
  const compositeShape = detectCompositeShape(
    claimsWithLeverage,
    edges,
    graph,
    cascadeRisks,
    ratios,
    signalStrength
  );
  
  // Build legacy ProblemStructure for backwards compat
  const shape: ProblemStructure = {
    primaryPattern: compositeShape.legacyPattern,
    confidence: compositeShape.primaryConfidence,
    evidence: compositeShape.evidence,
    implications: SHAPE_IMPLICATIONS[compositeShape.legacyPattern],
    scores: {}, // No longer computed but kept for compat
    baseConfidence: compositeShape.primaryConfidence,
    signalPenalty: 0,
    fragilityPenalty: { 
      total: 0, 
      lowSupportArticulations: 0, 
      conditionalConflicts: 0, 
      disconnectedConsensus: false 
    },
    signalStrength,
    runnerUpPattern: undefined,
    // NEW: Attach composite shape
    compositeShape
  };
```

The rest of the shape data building can remain (it uses `compositeShape.legacyPattern`), but ensure you also pass `compositeShape` through to the analysis output.

---

## Part 4: Changes to `concierge-service.ts`

### Step 4.1: Import New Types

Update imports at the top:

```typescript
import {
    ProblemStructure,
    StructuralAnalysis,
    CompositeShape,
    DissentPatternData,
    ChallengedPatternData,
    KeystonePatternData,
    ChainPatternData,
    FragilePatternData,
    ConditionalPatternData,
    OrphanedPatternData,
    // ... existing imports
} from "../../shared/contract";
```

### Step 4.2: Add New Flow Builder Using Composite Shape

Add this function after the existing flow builders:

```typescript
// ═══════════════════════════════════════════════════════════════════════════
// COMPOSITE SHAPE FLOW/FRICTION BUILDERS
// ═══════════════════════════════════════════════════════════════════════════

function buildFlowFromComposite(composite: CompositeShape, modelCount: number): string {
  const peakLabels = composite.peaks.slice(0, 3).map(p => `"${p.label}"`).join(', ');
  
  let flow = '';
  
  switch (composite.primary) {
    case 'convergent':
      flow += `**Narrative Gravity:** The landscape converges on ${peakLabels}.\n\n`;
      flow += composite.peaks.length === 1 
        ? `This is the dominant position with ${(composite.peaks[0].supportRatio * 100).toFixed(0)}% support.\n\n`
        : `These positions reinforce each other.\n\n`;
      
      composite.peaks.forEach(p => {
        flow += `• **${p.label}** [${(p.supportRatio * 100).toFixed(0)}%]\n`;
      });
      break;
      
    case 'forked':
      flow += `**The Fork:** Two or more valid paths exist.\n\n`;
      flow += `${peakLabels} are all well-supported but conflict.\n`;
      flow += `The choice between them depends on values you haven't stated.\n\n`;
      
      flow += `**Peak Relationship:** ${composite.peakRelationship}\n\n`;
      
      composite.peaks.forEach(p => {
        flow += `• **${p.label}** [${(p.supportRatio * 100).toFixed(0)}%]\n`;
      });
      break;
      
    case 'parallel':
      flow += `**Independent Dimensions:** ${peakLabels} address different aspects of the problem.\n\n`;
      flow += `They don't conflict because they don't interact.\n\n`;
      
      composite.peaks.forEach(p => {
        flow += `• **${p.label}** [${(p.supportRatio * 100).toFixed(0)}%]\n`;
      });
      break;
      
    case 'constrained':
      flow += `**Optimization Boundary:** ${peakLabels} represent tradeoffs.\n\n`;
      flow += `Choosing one means sacrificing aspects of others.\n\n`;
      
      composite.peaks.forEach(p => {
        flow += `• **${p.label}** [${(p.supportRatio * 100).toFixed(0)}%]\n`;
      });
      break;
      
    case 'sparse':
      flow += `**Weak Signal:** No position has strong support.\n\n`;
      flow += `The models diverge significantly, suggesting the problem is underspecified.\n\n`;
      
      if (composite.peaks.length > 0) {
        flow += `**Strongest signals:**\n`;
        composite.peaks.forEach(p => {
          flow += `• **${p.label}** [${(p.supportRatio * 100).toFixed(0)}%]\n`;
        });
      }
      break;
  }
  
  flow += '\n';
  return flow;
}

function buildFrictionFromComposite(
  composite: CompositeShape, 
  claims: EnrichedClaim[],
  modelCount: number
): string {
  const frictionParts: string[] = [];
  
  // ─────────────────────────────────────────────────────────────────────────
  // DISSENT IS PRIMARY FOR CONVERGENT/PARALLEL SHAPES
  // ─────────────────────────────────────────────────────────────────────────
  const dissentPattern = composite.patterns.find(p => p.type === 'dissent');
  
  if (composite.primary === 'convergent' || composite.primary === 'parallel') {
    if (dissentPattern) {
      const dissent = dissentPattern.data as DissentPatternData;
      
      if (dissent.strongestVoice) {
        frictionParts.push(
          `**The Minority Report:** "${dissent.strongestVoice.label}" ` +
          `(${(dissent.strongestVoice.supportRatio * 100).toFixed(0)}% support)\n\n` +
          `${dissent.strongestVoice.whyItMatters}\n\n` +
          `> "${dissent.strongestVoice.text}"`
        );
      }
      
      if (dissent.voices.length > 1) {
        const others = dissent.voices.slice(1, 3);
        frictionParts.push(
          `**Other Dissenting Voices:**\n` +
          others.map(v => `• "${v.label}" (${v.insightType.replace(/_/g, ' ')})`).join('\n')
        );
      }
      
      if (dissent.suppressedDimensions.length > 0) {
        frictionParts.push(
          `**Suppressed Dimensions:** The minority uniquely represents: ${dissent.suppressedDimensions.join(', ')}`
        );
      }
    } else {
      frictionParts.push(
        `**Unanimous Consensus Warning:** No dissenting voices detected.\n` +
        `Either the answer is genuinely clear, or all models share a blind spot.`
      );
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // OTHER PATTERNS
  // ─────────────────────────────────────────────────────────────────────────
  const otherPatterns = composite.patterns
    .filter(p => p.type !== 'dissent')
    .sort((a, b) => {
      const severityOrder = { high: 0, medium: 1, low: 2 };
      return severityOrder[a.severity] - severityOrder[b.severity];
    });
  
  for (const pattern of otherPatterns.slice(0, 2)) {
    switch (pattern.type) {
      case 'fragile':
        const frag = pattern.data as FragilePatternData;
        frictionParts.push(
          `**Fragile Foundation:** "${frag.fragilities[0].peak.label}" depends on ` +
          `"${frag.fragilities[0].weakFoundation.label}" ` +
          `(${(frag.fragilities[0].weakFoundation.supportRatio * 100).toFixed(0)}% support).\n` +
          `The consensus rests on contested ground.`
        );
        break;
        
      case 'keystone':
        const ks = pattern.data as KeystonePatternData;
        frictionParts.push(
          `**Keystone Risk:** Everything flows from "${ks.keystone.label}".\n` +
          `If this breaks, ${ks.cascadeSize} dependent claim(s) fall with it.`
        );
        break;
        
      case 'challenged':
        if (!dissentPattern) {
          const ch = pattern.data as ChallengedPatternData;
          frictionParts.push(
            `**Under Siege:** The floor is challenged by ${ch.challenges.length} claim(s).`
          );
        }
        break;
        
      case 'chain':
        const chain = pattern.data as ChainPatternData;
        if (chain.weakLinks.length > 0) {
          frictionParts.push(
            `**Chain Vulnerability:** ${chain.weakLinks.length} weak link(s) in the sequence.`
          );
        }
        break;
        
      case 'orphaned':
        const orphans = pattern.data as OrphanedPatternData;
        frictionParts.push(
          `**Disconnected Signal:** "${orphans.orphans[0].label}" has high support ` +
          `but isn't connected to anything. It may represent a missed dimension.`
        );
        break;
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // FOR FORKED SHAPES: What both sides miss
  // ─────────────────────────────────────────────────────────────────────────
  if (composite.primary === 'forked' && dissentPattern) {
    const dissent = dissentPattern.data as DissentPatternData;
    if (dissent.strongestVoice) {
      frictionParts.push(
        `**What Both Forks Miss:** "${dissent.strongestVoice.label}" isn't aligned with either position—it may represent the actual answer.`
      );
    }
  }
  
  // ─────────────────────────────────────────────────────────────────────────
  // FOR CONSTRAINED SHAPES: Emphasize the cost
  // ─────────────────────────────────────────────────────────────────────────
  if (composite.primary === 'constrained') {
    frictionParts.push(
      `**There is no resolution to a true tradeoff.** Choosing means accepting the cost of what you did not choose.`
    );
  }
  
  if (frictionParts.length === 0) {
    frictionParts.push(`**No significant friction detected.**`);
  }
  
  return frictionParts.join('\n\n');
}
```

### Step 4.3: Update `buildFlowSection` and `buildFrictionSection`

Modify these functions to check for composite shape first:

```typescript
function buildFlowSection(analysis: StructuralAnalysis): string {
  const { shape, landscape, claimsWithLeverage } = analysis;
  
  // Use composite shape if available (new system)
  if (shape.compositeShape) {
    return buildFlowFromComposite(shape.compositeShape, landscape.modelCount);
  }
  
  // Fall back to legacy builders
  const data = shape.data;
  if (!data) return "Structure data not available.\n";

  switch (shape.primaryPattern) {
    // ... existing switch cases remain unchanged
  }
}

function buildFrictionSection(analysis: StructuralAnalysis): string {
  const { shape, landscape, claimsWithLeverage } = analysis;
  
  // Use composite shape if available (new system)
  if (shape.compositeShape) {
    return buildFrictionFromComposite(
      shape.compositeShape, 
      claimsWithLeverage,
      landscape.modelCount
    );
  }
  
  // Fall back to legacy builders
  const data = shape.data;
  if (!data) return "Friction data not available.\n";

  switch (shape.primaryPattern) {
    // ... existing switch cases remain unchanged
  }
}
```

### Step 4.4: Update `buildTransferSection`

```typescript
function buildTransferSection(analysis: StructuralAnalysis): string {
  const { shape } = analysis;

  let transfer = "";

  // Use composite shape transfer question if available
  const transferQuestion = shape.compositeShape?.transferQuestion || 
    getTransferQuestion(shape.primaryPattern, shape.data);
  
  transfer += `**The question this hands to you:**\n\n`;
  transfer += `${transferQuestion}\n\n`;

  const whatWouldHelp = getWhatWouldHelp(shape.primaryPattern, shape.data, analysis);
  if (whatWouldHelp.length > 0) {
    transfer += `**What would help:**\n`;
    whatWouldHelp.forEach(w => {
      transfer += `• ${w}\n`;
    });
    transfer += `\n`;
  }

  return transfer;
}
```

### Step 4.5: Update Topology Name/Description for New Shapes

Update `getTopologyName` and `getTopologyDescription`:

```typescript
function getTopologyName(pattern: string): string {
  const names: Record<string, string> = {
    settled: "CONVERGENT",
    contested: "FORKED",
    keystone: "HUB-CENTRIC",
    linear: "SEQUENTIAL",
    tradeoff: "CONSTRAINED",
    dimensional: "PARALLEL",
    exploratory: "SPARSE",
    contextual: "CONDITIONAL",
  };
  return names[pattern] || pattern.toUpperCase();
}

function getTopologyDescription(pattern: string): string {
  const descriptions: Record<string, string> = {
    settled:
      "Multiple reasoning paths converge on a central cluster. " +
      "Strong agreement exists, but check the minority report—consensus can mask blind spots.",
    contested:
      "The structure contains genuine opposition between well-supported positions. " +
      "This is a real fork—choosing one path forecloses another. The question is: what determines which path applies?",
    keystone:
      "The structure radiates from a central hub. Many claims depend on one foundation. " +
      "If that foundation is wrong, the cascade is significant.",
    linear:
      "The structure forms sequential chains of prerequisites. " +
      "Order matters. Validate early steps before proceeding.",
    tradeoff:
      "The structure contains explicit optimization boundaries. " +
      "You cannot maximize both. What are you optimizing for?",
    dimensional:
      "The structure fragments into independent clusters. " +
      "Different lenses on the problem that don't directly interact. Which dimension matters most?",
    exploratory:
      "The structure is sparse or fragmented. Low coherence. " +
      "Either the domain is underexplored, the question was ambiguous, or perspectives diverged significantly.",
    contextual:
      "The structure is conditional—different paths activate based on specific inputs. " +
      "There is no universal answer; it depends on context the system does not have.",
  };
  return descriptions[pattern] || "Pattern detected but not characterized.";
}
```

### Step 4.6: Update Shape Guidance

Update `getShapeGuidance` to reference new terminology and emphasize dissent:

```typescript
export function getShapeGuidance(shape: ProblemStructure): string {
  // Check for composite shape
  const composite = shape.compositeShape;
  const hasDissentPattern = composite?.patterns.some(p => p.type === 'dissent');
  
  const guidance: Record<ProblemStructure['primaryPattern'], string> = {
    settled: `**Shape Note: CONVERGENT**
Strong agreement exists. ${hasDissentPattern ? 'But there is dissent—surface it.' : 'Watch for blind spots in unanimous consensus.'}
Lead with the answer, but make the minority report visible. Consensus isn't always correct.`,

    contested: `**Shape Note: FORKED**
Genuine disagreement exists between well-supported positions. This is a real fork, not uncertainty.
Present both paths as valid. Help them see what each choice requires and forecloses.
Don't pick a side unless they give you context that resolves the fork.`,

    keystone: `**Shape Note: HUB-CENTRIC**
Everything hinges on one critical claim. Center your response around it.
Show what depends on it. If they ask "why" or "what if," stress-test the keystone.
If it fails, acknowledge the cascade honestly.`,

    linear: `**Shape Note: SEQUENTIAL**
There's a clear sequence with prerequisites. Walk through steps in order.
Emphasize why order matters. Help them identify where they are in the chain.
Flag weak links—steps with low support that could break the sequence.`,

    tradeoff: `**Shape Note: CONSTRAINED**
Explicit tradeoffs exist. There is no universal best.
Map what is sacrificed for what is gained. Ask about priorities.
Don't force a choice—show the consequences of each path.`,

    dimensional: `**Shape Note: PARALLEL**
Multiple valid dimensions exist that don't directly interact.
Ask which dimension matters most to them. Don't collapse prematurely.
Each dimension may have its own answer.`,

    contextual: `**Shape Note: CONDITIONAL**
The answer depends on specific context you don't have.
Ask for the missing context directly. Explain how the answer changes based on it.
Don't guess—show the branches and let them pick.`,

    exploratory: `**Shape Note: SPARSE**
Structure is weak. Low confidence. Be honest about uncertainty.
Surface what signals exist. Ask clarifying questions.
Don't fabricate certainty where none exists.`,
  };

  return guidance[shape.primaryPattern] || guidance.exploratory;
}
```

---

## Part 5: Testing & Validation

After implementing changes, verify:

1. **Peak detection scales correctly:**
   - With 3 models, peaks need 2+ supporters (67%)
   - With 6 models, peaks need 4+ supporters (67%)
   - With 10 models, peaks need 6+ supporters (60%)

2. **Dissent is always surfaced for convergent shapes:**
   - Run a query that produces high agreement
   - Verify the Friction section contains "The Minority Report"

3. **Forked shapes are detected when peaks conflict:**
   - Create a scenario with two claims both at ~60% support that conflict
   - Verify primary shape is FORKED, not SETTLED

4. **Legacy compatibility:**
   - Existing shape data builders should still work via `compositeShape.legacyPattern`
   - No breaking changes to existing API consumers

5. **Transfer questions are meaningful:**
   - For CONVERGENT: Should ask about minority report validity
   - For FORKED: Should ask what determines the right path
   - For CONSTRAINED: Should ask what they're optimizing for

---

## Part 6: Summary of Key Files Changed

| File | Changes |
|------|---------|
| `shared/contract.ts` | Add `PrimaryShape`, `SecondaryPattern`, `DissentPatternData`, `CompositeShape` types |
| `prompt-methods.ts` | Add peak analysis, primary shape detection, secondary pattern detection (especially DISSENT), composite shape builder |
| `concierge-service.ts` | Add composite-aware Flow/Friction builders, update shape guidance to emphasize dissent |

---

## Part 7: The Core Philosophy to Remember

1. **Shape is determined by peak relationships, not by scoring formulas.**
2. **Dissent is signal, not noise.** Always surface minority voices for convergent shapes.
3. **The user doesn't trust consensus—and they're often right.** The system's job is to show both the dominant view AND what challenges it.
4. **Flow shows the terrain. Friction shows the cracks.** Both are always present.
5. **Thresholds are ratios (50%, 25%), not absolute counts.** This scales with model count automatically.