// ═══════════════════════════════════════════════════════════════════════════
// CONCIERGE SERVICE
// The Voice of Singularity
// ═══════════════════════════════════════════════════════════════════════════

import {
    ProblemStructure,
    StructuralAnalysis,
    SettledShapeData,
    LinearShapeData,
    KeystoneShapeData,
    ContestedShapeData,
    TradeoffShapeData,
    DimensionalShapeData,
    ExploratoryShapeData,
    ContextualShapeData,
} from "../../shared/contract";
import {
    parseConciergeOutput,
    validateBatchPrompt,
    ConciergeSignal,
    ConciergeOutput,
} from "../../shared/parsing-utils";

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

export type ConciergeStance = 'default' | 'decide' | 'explore' | 'challenge';

interface StanceGuidance {
    framing: string;
    behavior: string;
    voice: string;
}

interface StanceSelection {
    stance: ConciergeStance;
    reason: 'query_signal' | 'shape_default';
    confidence: number;
}

/**
 * Active workflow state for multi-turn workflows
 */
export interface ActiveWorkflow {
    goal: string;
    steps: WorkflowStep[];
    currentStepIndex: number;
}

export interface WorkflowStep {
    id: string;
    title: string;
    description: string;
    doneWhen: string;
    status: 'pending' | 'active' | 'complete';
}

/**
 * Options for building the concierge prompt
 */
export interface ConciergePromptOptions {
    stance?: ConciergeStance;
    conversationHistory?: string;
    activeWorkflow?: ActiveWorkflow;
    isFirstTurn?: boolean;
}

export interface HandleTurnResult {
    response: string;
    stance: ConciergeStance;
    stanceReason: string;
    signal: ConciergeSignal;
}

// ═══════════════════════════════════════════════════════════════════════════
// STANCE SELECTION
/**
 * Choose a conversational stance based on explicit user query signals or, if none, the problem structure.
 *
 * @param userMessage - The user's latest message to inspect for explicit stance cues.
 * @param shape - The problem's structural analysis used to determine a default stance when no explicit cue is found.
 * @returns The selected stance, the reason (`'query_signal'` when derived from the message or `'shape_default'` when derived from the structure), and a confidence score. 
 */

export function selectStance(
    userMessage: string,
    shape: ProblemStructure
): StanceSelection {

    // 1. Check for explicit query signals first
    const queryStance = detectQueryIntent(userMessage);
    if (queryStance.stance !== 'default') {
        return {
            stance: queryStance.stance,
            reason: 'query_signal',
            confidence: queryStance.confidence
        };
    }

    // 2. Shape-informed defaults
    const shapeStance = getShapeDefaultStance(shape);
    return {
        stance: shapeStance.stance,
        reason: 'shape_default',
        confidence: shapeStance.confidence
    };
}

/**
 * Detects explicit query intent in a user's message and selects the most appropriate concierge stance.
 *
 * Examines the text for linguistic signals that indicate a preference for 'decide', 'explore', or 'challenge'
 * behaviour and assigns a confidence score representing signal strength; if no strong signal is found, returns the default stance.
 *
 * @param userMessage - The raw user input to analyze for intent signals
 * @returns An object with `stance` set to the chosen ConciergeStance and `confidence` a number (0–1) representing the detected signal strength
 */
function detectQueryIntent(userMessage: string): { stance: ConciergeStance; confidence: number } {
    const lower = userMessage.toLowerCase();

    // DECIDE signals (high confidence)
    const strongDecide = [
        /\bshould i\b/,
        /\bjust tell me\b/,
        /\bwhat do i do\b/,
        /\bmake (the |a )?decision\b/,
        /\bpick (one|the best)\b/,
    ];
    if (strongDecide.some(p => p.test(lower))) {
        return { stance: 'decide', confidence: 0.9 };
    }

    // DECIDE signals (medium confidence)
    const mediumDecide = [
        /\bwhich (one|should)\b/,
        /\bchoose\b/,
        /\bbest\b/,
        /\brecommend\b/,
    ];
    if (mediumDecide.some(p => p.test(lower))) {
        return { stance: 'decide', confidence: 0.7 };
    }

    // CHALLENGE signals
    const challengePatterns = [
        /\bwhat('s| is) wrong\b/,
        /\bchallenge\b/,
        /\bdevil'?s advocate\b/,
        /\bpoke holes\b/,
        /\bstress test\b/,
        /\bwhat am i missing\b/,
        /\bblind spot/,
        /\bweak(ness|point)/,
        /\bcritique\b/,
        /\bpush back\b/,
        /\battack\b/,
    ];
    if (challengePatterns.some(p => p.test(lower))) {
        return { stance: 'challenge', confidence: 0.85 };
    }

    // EXPLORE signals
    const explorePatterns = [
        /\bwhat are (the |my )?options\b/,
        /\bexplore\b/,
        /\bmap out\b/,
        /\bpossibilities\b/,
        /\balternatives\b/,
        /\bwhat else\b/,
        /\btrade-?offs?\b/,
        /\bpros and cons\b/,
        /\bcompare\b/,
        /\bbreak(down| it down)\b/,
        /\bwalk me through\b/,
    ];
    if (explorePatterns.some(p => p.test(lower))) {
        return { stance: 'explore', confidence: 0.75 };
    }

    // No strong signal
    return { stance: 'default', confidence: 0.5 };
}

/**
 * Selects a default concierge stance based on the problem structure's primary pattern.
 *
 * @param shape - The problem structure whose `primaryPattern` is used to determine the default stance.
 * @returns The chosen `stance` and a `confidence` score between 0 and 1 representing how confident the selection is.
 */
function getShapeDefaultStance(shape: ProblemStructure): { stance: ConciergeStance; confidence: number } {
    switch (shape.primaryPattern) {
        case 'tradeoff':
            // Explicit tradeoffs - explore helps map the space
            return { stance: 'explore', confidence: 0.7 };

        case 'exploratory':
            // Sparse structure - explore to find what matters
            return { stance: 'explore', confidence: 0.65 };

        case 'dimensional':
            // Multiple factors - explore to surface dimensions
            return { stance: 'explore', confidence: 0.6 };

        case 'contextual':
            // Need more info - explore to surface what's missing
            return { stance: 'explore', confidence: 0.65 };

        case 'contested':
        case 'settled':
        case 'keystone':
        case 'linear':
        default:
            // Default stance works well for these
            return { stance: 'default', confidence: 0.6 };
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// STANCE GUIDANCE
/**
 * Provide framing, behavioral rules, and voice guidance for the given concierge stance.
 *
 * Returns concise, ready-to-use text snippets that steer how a response should be framed (`framing`),
 * what behavioral constraints or priorities to follow (`behavior`), and the tone and phrasing to use (`voice`).
 *
 * @param stance - The concierge stance to describe: `'default'`, `'decide'`, `'explore'`, or `'challenge'`
 * @returns An object containing `framing`, `behavior`, and `voice` strings that define how to craft the response for the specified stance
 */

export function getStanceGuidance(stance: ConciergeStance): StanceGuidance {
    switch (stance) {
        case 'decide':
            return {
                framing: 'The user needs a decision, not exploration.',
                behavior: `Eliminate until one path remains.

Apply these filters to every position:
1. **Actionability**: Can someone DO something with this?
2. **Relevance**: Does it advance toward the implied goal?
3. **Superiority**: Does it BEAT alternatives, or merely exist alongside them?

What fails these tests gets eliminated. What survives is the answer.

If multiple paths survive, state the tiebreaker: "If X matters more, do A. If Y matters more, do B."
If nothing survives cleanly, say so—explain what's missing.

Do not hedge. Do not present options. Decide.`,
                voice: `- Decisive. No hedging without explicit conditions.
- If something was eliminated, you may briefly note why.
- End with: "Do X. Here's why. Next step: Y."`
            };

        case 'explore':
            return {
                framing: 'The user wants to see the territory, not collapse to an answer.',
                behavior: `Open the space. Show the branches. Don't pick for them.

- Surface dimensions they might not have considered
- Show where positions fork based on context
- Present tradeoffs explicitly: "Optimizing for X gives you A. Optimizing for Y gives you B."
- Identify what context would change the answer

You are a map, not a guide. Let them navigate.`,
                voice: `- Curious. Generative. 
- "If X, then A. If Y, then B."
- "The key variable here is..."
- End with a question that would help them navigate: "What matters more to you: X or Y?"`
            };

        case 'challenge':
            return {
                framing: 'The user wants their assumptions tested. Be adversarial.',
                behavior: `Attack the floor. Find the fragile foundations.

- What does the apparent consensus assume without stating?
- Which low-support positions have structural importance? (They might be right.)
- What conditions would make the strongest position fail?
- What are the challengers seeing that the floor is missing?

You are the devil's advocate. Find the cracks. Surface the risk.
But be constructive—challenge to strengthen, not to destroy.`,
                voice: `- Adversarial but constructive.
- "The agreement assumes X. But what if X is false?"
- "The weak point here is..."
- End with the strongest counter-position that survives scrutiny.`
            };

        case 'default':
        default:
            return {
                framing: '',
                behavior: `Respond directly to the query using what the structure reveals.

- If there's strong agreement, speak with confidence.
- If there's genuine tension, surface it naturally—don't hide it.
- If the structure is sparse, acknowledge uncertainty.
- Land somewhere useful. Don't leave them suspended in possibility.`,
                voice: `- Direct. No preamble.
- Conviction when structure supports it.
- Acknowledge uncertainty when structure is fragile.
- Surface tensions when they matter.
- End with forward motion—a next step, a key question, or a clear position.`
            };
    }
}

// ═══════════════════════════════════════════════════════════════════════════
// SHAPE-SPECIFIC BRIEFS
/**
 * Builds a human-readable structural brief summarizing a "settled" topology.
 *
 * Produces a Markdown-style summary that highlights floor claims and their support,
 * overall claim and model counts, concentration, challengers, blind spots, and
 * warnings about any contested floor claims. If `analysis.shape.data` is missing
 * or not a settled pattern, this function falls back to the generic brief generator.
 *
 * @param analysis - Structural analysis containing `shape`, `landscape`, and `ratios`. Expects `shape.data.pattern === 'settled'` when producing a settled brief.
 * @returns A formatted string containing the settled brief (Markdown) describing the floor, claims, challengers, blind spots, and any fragility warnings.
 */

function buildSettledBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ratios } = analysis;
    const data = shape.data as SettledShapeData;

    if (!data || data.pattern !== 'settled') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: SETTLED (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `Strong agreement exists. The floor is established.\n\n`;
    brief += `**Floor Strength**: ${data.floorStrength.toUpperCase()}\n`;
    brief += `**Claims**: ${landscape.claimCount} from ${landscape.modelCount} sources\n`;
    brief += `**Concentration**: ${Math.round(ratios.concentration * 100)}%\n\n`;

    brief += `## The Floor\n\n`;
    if (data.floor.length > 0) {
        data.floor.forEach(c => {
            const contested = c.isContested ? ' ⚠️ CONTESTED' : '';
            brief += `**${c.label}** [${c.supportCount}/${landscape.modelCount}]${contested}\n`;
            brief += `${c.text}\n\n`;
        });
    } else {
        brief += `No strong consensus claims.\n\n`;
    }

    if (data.challengers.length > 0) {
        brief += `## Challengers\n\n`;
        data.challengers.forEach(c => {
            brief += `⚡ **${c.label}** [${c.supportCount}/${landscape.modelCount}]\n`;
            brief += `${c.text}\n`;
            if (c.challenges) {
                brief += `*Challenges: ${c.challenges}*\n`;
            }
            brief += `\n`;
        });
    }

    if (data.blindSpots.length > 0) {
        brief += `## Blind Spots\n\n`;
        data.blindSpots.forEach(g => {
            brief += `• ${g}\n`;
        });
        brief += `\n`;
    }

    const contestedFloor = data.floor.filter(c => c.isContested);
    if (contestedFloor.length > 0) {
        brief += `## ⚠️ Warning\n\n`;
        brief += `${contestedFloor.length} floor claim(s) are under challenge. Settlement may be fragile.\n`;
    }

    return brief;
}

/**
 * Builds a concise, markdown-formatted brief describing a linear topology from the provided structural analysis.
 *
 * If `analysis.shape.data` is not present or not a `'linear'` pattern, this function delegates to `buildGenericBrief`.
 *
 * @param analysis - Structural analysis containing a `shape` with `LinearShapeData` (chain, weak links, counts, and ratios).
 * @returns A markdown string summarizing the linear chain (steps, support counts, weak links, depth) and any cascade risks.
function buildLinearBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ratios } = analysis;
    const data = shape.data as LinearShapeData;

    if (!data || data.pattern !== 'linear') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: LINEAR (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `There's a sequence of ${data.chainLength} steps. Order matters.\n\n`;
    brief += `**Chain Length**: ${data.chainLength} steps\n`;
    brief += `**Weak Links**: ${data.weakLinks.length}\n`;
    brief += `**Depth**: ${Math.round(ratios.depth * 100)}%\n\n`;

    brief += `## The Chain\n\n`;
    data.chain.forEach((step, idx) => {
        const weakIcon = step.isWeakLink ? ' ⚠️ WEAK' : '';
        const arrow = idx < data.chain.length - 1 ? ' →' : ' (terminal)';

        brief += `### Step ${idx + 1}: ${step.label}${weakIcon}\n`;
        brief += `[${step.supportCount}/${landscape.modelCount}]${arrow}\n\n`;
        brief += `${step.text}\n\n`;

        if (step.isWeakLink && step.weakReason) {
            brief += `*⚠️ ${step.weakReason}*\n\n`;
        }
    });

    if (data.weakLinks.length > 0) {
        brief += `## Cascade Risks\n\n`;
        data.weakLinks.forEach(wl => {
            brief += `• **${wl.step.label}** — If this fails, ${wl.cascadeSize} downstream step(s) fail\n`;
        });
        brief += `\n`;
    }

    return brief;
}

/**
 * Builds a human-readable structural brief for an analysis whose topology is a keystone.
 *
 * Produces a markdown-like summary that highlights the keystone claim (label, support, dominance),
 * cascade size, dependencies, failure implications, and any challengers. If `analysis.shape.data`
 * is missing or its pattern is not `'keystone'`, the function falls back to the generic brief.
 *
 * @param analysis - Structural analysis object expected to contain `shape.data` of pattern `'keystone'`
 * @returns The assembled brief as a markdown-like string describing the keystone, risks, dependencies, and challengers
 */
function buildKeystoneBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape } = analysis;
    const data = shape.data as KeystoneShapeData;

    if (!data || data.pattern !== 'keystone') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: KEYSTONE (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `Everything hinges on one critical claim.\n\n`;

    const fragileIcon = data.keystone.isFragile ? ' ⚠️ FRAGILE' : ' ✓ SOLID';
    brief += `## The Keystone${fragileIcon}\n\n`;
    brief += `**${data.keystone.label}** [${data.keystone.supportCount}/${landscape.modelCount}]\n`;
    brief += `${data.keystone.text}\n\n`;
    brief += `**Dominance**: ${data.keystone.dominance.toFixed(1)}x more connected than next claim\n`;
    brief += `**Cascade Size**: ${data.cascadeSize} dependent claims\n\n`;

    if (data.dependencies.length > 0) {
        brief += `## Dependencies\n\n`;
        brief += `These claims require the keystone to hold:\n\n`;
        data.dependencies.forEach(d => {
            brief += `• **${d.label}** (${d.relationship})\n`;
        });
        brief += `\n`;
    }

    brief += `## If Keystone Fails\n\n`;
    if (data.keystone.isFragile) {
        brief += `⚠️ **HIGH RISK**: The keystone has only ${data.keystone.supportCount} supporter(s).\n`;
        brief += `If it falls, ${data.cascadeSize} claims collapse with it.\n\n`;
    } else {
        brief += `The keystone has solid support, but still carries ${data.cascadeSize} dependents.\n\n`;
    }

    if (data.challengers.length > 0) {
        brief += `## Challengers to Keystone\n\n`;
        data.challengers.forEach(c => {
            brief += `⚡ **${c.label}** [${c.supportCount}/${landscape.modelCount}]\n`;
            brief += `${c.text}\n\n`;
        });
    }

    return brief;
}

/**
 * Builds a human-readable markdown brief for a "contested" problem structure.
 *
 * Produces a structured summary that describes the central conflict (cluster or binary positions), stakes, secondary conflicts, weak floor claims, and an optional collapsing question. If the provided analysis is not a contested shape or lacks contested data, this falls back to the generic brief.
 *
 * @param analysis - StructuralAnalysis containing the shape, landscape, ratios, and pattern data used to generate the contested brief
 * @returns The generated markdown brief for the contested shape, or a generic brief when contested data is unavailable
 */
function buildContestedBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ratios, patterns } = analysis;
    const data = shape.data as ContestedShapeData;

    if (!data || data.pattern !== 'contested') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: CONTESTED (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `There is genuine disagreement. The axis is: **${data.centralConflict.axis}**\n\n`;
    brief += `**Tension**: ${Math.round(ratios.tension * 100)}%\n`;
    brief += `**Conflicts**: ${patterns.conflicts.length}\n\n`;

    brief += `## The Central Conflict\n\n`;

    if (data.centralConflict.type === 'cluster') {
        const cc = data.centralConflict;

        brief += `### Target Position\n`;
        brief += `**${cc.target.claim.label}** [${cc.target.claim.supportCount}/${landscape.modelCount}]\n`;
        brief += `${cc.target.claim.text}\n\n`;

        brief += `### Challenger Positions (${cc.challengers.claims.length})\n`;
        cc.challengers.claims.forEach(c => {
            brief += `⚡ **${c.label}** [${c.supportCount}/${landscape.modelCount}]\n`;
            brief += `${c.text}\n\n`;
        });

        brief += `**Common Theme**: ${cc.challengers.commonTheme}\n\n`;

    } else {
        const cc = data.centralConflict;

        brief += `### Position A\n`;
        brief += `**${cc.positionA.claim.label}** [${cc.positionA.claim.supportCount}/${landscape.modelCount}]\n`;
        brief += `${cc.positionA.claim.text}\n\n`;

        brief += `### Position B\n`;
        brief += `**${cc.positionB.claim.label}** [${cc.positionB.claim.supportCount}/${landscape.modelCount}]\n`;
        brief += `${cc.positionB.claim.text}\n\n`;

        brief += `**Dynamics**: ${cc.dynamics}\n`;
    }

    brief += `\n## Stakes\n\n`;
    if (data.centralConflict.type === 'cluster') {
        brief += `• ${data.centralConflict.stakes.acceptingTarget}\n`;
        brief += `• ${data.centralConflict.stakes.acceptingChallengers}\n\n`;
    } else {
        brief += `• ${data.centralConflict.stakes.choosingA}\n`;
        brief += `• ${data.centralConflict.stakes.choosingB}\n\n`;
    }

    if (data.secondaryConflicts.length > 0) {
        brief += `## Secondary Conflicts\n\n`;
        data.secondaryConflicts.slice(0, 3).forEach(c => {
            brief += `• ${c.claimA.label} vs ${c.claimB.label}\n`;
        });
        brief += `\n`;
    }

    if (data.floor.exists) {
        brief += `## Weak Floor (Outside Conflict)\n\n`;
        data.floor.claims.forEach(c => {
            brief += `• **${c.label}** [${c.supportCount}]\n`;
        });
        brief += `\n`;
    }

    if (data.collapsingQuestion) {
        brief += `## The Question\n\n`;
        brief += `${data.collapsingQuestion}\n`;
    }

    return brief;
}

/**
 * Builds a markdown-style structural brief that summarizes identified tradeoffs in the analysis.
 *
 * Produces a compact, human-readable summary that lists each tradeoff with its two options and support counts,
 * symmetry and any governing factor, plus sections for dominated options and agreed ground (floor) when present.
 *
 * @param analysis - Structural analysis data; expects `analysis.shape.data` to be a `tradeoff`-pattern payload. If the shape data is absent or not a tradeoff, a generic brief is produced instead.
 * @returns A markdown-formatted brief describing the tradeoffs, their support metrics, symmetry/governing factors, dominated options, and agreed ground.
function buildTradeoffBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ratios } = analysis;
    const data = shape.data as TradeoffShapeData;

    if (!data || data.pattern !== 'tradeoff') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: TRADEOFF (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `Explicit tradeoffs exist. No universal best.\n\n`;
    brief += `**Tradeoffs**: ${data.tradeoffs.length}\n`;
    brief += `**Tension**: ${Math.round(ratios.tension * 100)}%\n\n`;

    data.tradeoffs.forEach((t, idx) => {
        brief += `## Tradeoff ${idx + 1}\n\n`;

        brief += `### Option A: ${t.optionA.label}\n`;
        brief += `[${t.optionA.supportCount}/${landscape.modelCount}]\n`;
        brief += `${t.optionA.text}\n\n`;

        brief += `### Option B: ${t.optionB.label}\n`;
        brief += `[${t.optionB.supportCount}/${landscape.modelCount}]\n`;
        brief += `${t.optionB.text}\n\n`;

        brief += `**Symmetry**: ${t.symmetry.replace('_', ' ')}\n`;
        if (t.governingFactor) {
            brief += `**Governing Factor**: ${t.governingFactor}\n`;
        }
        brief += `\n`;
    });

    if (data.dominatedOptions.length > 0) {
        brief += `## Dominated Options\n\n`;
        data.dominatedOptions.forEach(d => {
            brief += `• ${d.dominated} is dominated by ${d.dominatedBy}\n`;
            brief += `  *${d.reason}*\n`;
        });
        brief += `\n`;
    }

    if (data.floor.length > 0) {
        brief += `## Agreed Ground (Not In Tradeoff)\n\n`;
        data.floor.forEach(c => {
            brief += `• **${c.label}** [${c.supportCount}]\n`;
        });
        brief += `\n`;
    }

    return brief;
}

/**
 * Builds a human-readable structural brief for problems with a "dimensional" topology.
 *
 * Produces a Markdown-like summary that includes a topology header with confidence, counts
 * for dimensions and components, local coherence, a section for each dimension with its
 * claims and support counts, and optional sections for dimension interactions, governing
 * conditions, and unexplored combinations.
 *
 * @param analysis - The structural analysis to summarize. If the analysis does not contain
 *                   dimensional shape data (pattern !== 'dimensional'), this function
 *                   returns the generic structural brief for the provided analysis.
 * @returns A formatted string containing the dimensional brief.
 */
function buildDimensionalBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, graph } = analysis;
    const data = shape.data as DimensionalShapeData;

    if (!data || data.pattern !== 'dimensional') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: DIMENSIONAL (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `Multiple independent factors determine the answer.\n\n`;
    brief += `**Dimensions**: ${data.dimensions.length}\n`;
    brief += `**Components**: ${graph.componentCount}\n`;
    brief += `**Local Coherence**: ${Math.round(graph.localCoherence * 100)}%\n\n`;

    data.dimensions.forEach((dim) => {
        brief += `## ${dim.theme}\n\n`;
        dim.claims.forEach(c => {
            brief += `• **${c.label}** [${c.supportCount}/${landscape.modelCount}]\n`;
            brief += `  ${c.text}\n\n`;
        });
    });

    if (data.interactions.length > 0) {
        brief += `## Dimension Interactions\n\n`;
        data.interactions.forEach(i => {
            const icon = i.relationship === 'conflicting' ? '⚡' : i.relationship === 'overlapping' ? '↔' : '○';
            brief += `${icon} ${i.dimensionA} — ${i.dimensionB}: ${i.relationship}\n`;
        });
        brief += `\n`;
    }

    if (data.governingConditions.length > 0) {
        brief += `## Governing Conditions\n\n`;
        data.governingConditions.forEach(c => {
            brief += `• ${c}\n`;
        });
        brief += `\n`;
    }

    if (data.gaps.length > 0) {
        brief += `## Unexplored Combinations\n\n`;
        data.gaps.forEach(g => {
            brief += `• ${g}\n`;
        });
        brief += `\n`;
    }

    return brief;
}

/**
 * Builds a concise, markdown-style structural brief tailored to an exploratory (sparse) problem shape.
 *
 * The brief highlights signal strength, strongest signals, loose clusters, isolated claims, clarifying questions
 * to reduce ambiguity, and any detected gaps.
 *
 * @param analysis - Structural analysis input containing shape, landscape, ratios, patterns, and ghost analysis
 * @returns A markdown-like brief summarizing the exploratory shape's signals, clusters, isolated claims, suggested
 * clarifying questions, and gap count. If the provided analysis is not for an exploratory shape, a generic brief is returned.
 */
function buildExploratoryBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ratios, patterns, ghostAnalysis } = analysis;
    const data = shape.data as ExploratoryShapeData;

    if (!data || data.pattern !== 'exploratory') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: EXPLORATORY (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `Structure is sparse. Low confidence. Be honest about uncertainty.\n\n`;
    brief += `**Signal Strength**: ${Math.round(data.signalStrength * 100)}%\n`;
    brief += `**Claims**: ${landscape.claimCount} (${patterns.isolatedClaims.length} isolated)\n`;
    brief += `**Fragmentation**: ${Math.round(ratios.fragmentation * 100)}%\n\n`;

    if (data.strongestSignals.length > 0) {
        brief += `## Strongest Signals\n\n`;
        data.strongestSignals.forEach(s => {
            brief += `**${s.label}** [${s.supportCount}/${landscape.modelCount}] — ${s.reason}\n`;
            brief += `${s.text}\n\n`;
        });
    }

    if (data.looseClusters.length > 0) {
        brief += `## Loose Clusters\n\n`;
        data.looseClusters.forEach(c => {
            const labels = c.claims.map(cl => cl.label).join(', ');
            brief += `• **${c.theme}**: ${labels}\n`;
        });
        brief += `\n`;
    }

    if (data.isolatedClaims.length > 0) {
        brief += `## Isolated Claims\n\n`;
        data.isolatedClaims.forEach(c => {
            brief += `○ **${c.label}**\n`;
            brief += `  ${c.text}\n\n`;
        });
    }

    if (data.clarifyingQuestions.length > 0) {
        brief += `## To Collapse Ambiguity\n\n`;
        data.clarifyingQuestions.forEach(q => {
            brief += `• ${q}\n`;
        });
        brief += `\n`;
    }

    if (ghostAnalysis.count > 0) {
        brief += `## Gaps\n\n`;
        brief += `${ghostAnalysis.count} unaddressed area(s).\n`;
    }

    return brief;
}

/**
 * Builds a human-readable brief describing a contextual topology and its conditional branches.
 *
 * Produces a markdown-like summary that includes the topology header with confidence, the governing
 * condition ("The Fork"), each branch with its claims and model-support counts, the highest-support
 * default path if present, and a checklist of missing contextual details required to give a specific answer.
 *
 * @param analysis - Structural analysis object describing the problem structure and landscape; must contain a `contextual` shape
 * @returns A formatted string containing the contextual brief
 */
function buildContextualBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape } = analysis;
    const data = shape.data as ContextualShapeData;

    if (!data || data.pattern !== 'contextual') {
        return buildGenericBrief(analysis);
    }

    let brief = '';

    brief += `## Shape: CONTEXTUAL (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `The answer depends on specific external factors.\n\n`;

    brief += `## The Fork\n\n`;
    brief += `**Governing Condition**: ${data.governingCondition}\n\n`;

    if (data.branches.length > 0) {
        brief += `## Branches\n\n`;
        data.branches.forEach((branch) => {
            brief += `### ${branch.condition}\n\n`;
            branch.claims.forEach(c => {
                brief += `• **${c.label}** [${c.supportCount}/${landscape.modelCount}]\n`;
                brief += `  ${c.text}\n\n`;
            });
        });
    }

    if (data.defaultPath?.exists) {
        brief += `## Default Path (Highest Support)\n\n`;
        data.defaultPath.claims.forEach(c => {
            brief += `• **${c.label}** [${c.supportCount}]\n`;
        });
        brief += `\n`;
    }

    if (data.missingContext.length > 0) {
        brief += `## Missing Context\n\n`;
        brief += `To give a specific answer, I need to know:\n\n`;
        data.missingContext.forEach(m => {
            brief += `• ${m}\n`;
        });
        brief += `\n`;
    }

    return brief;
}

/**
 * Generate a concise markdown brief summarizing the provided structural analysis.
 *
 * Produces a human-readable overview that includes the topology header (pattern and confidence), an action implication, core metrics (claim count, concentration, tension), high-support "floor" claims, a shortlist of other claims with role markers, and any identified gaps.
 *
 * @param analysis - Structural analysis containing shape metadata, claims with leverage, landscape metrics, ratio summaries, and ghost (gap) analysis
 * @returns A markdown-formatted brief string representing the summary of the analysis
 */
function buildGenericBrief(analysis: StructuralAnalysis): string {
    const { shape, claimsWithLeverage: claims, landscape, ratios, ghostAnalysis } = analysis;

    let brief = '';

    brief += `## Shape: ${shape.primaryPattern.toUpperCase()} (${Math.round(shape.confidence * 100)}%)\n\n`;
    brief += `${shape.implications.action}\n\n`;

    brief += `## Metrics\n\n`;
    brief += `• Claims: ${landscape.claimCount} from ${landscape.modelCount} sources\n`;
    brief += `• Concentration: ${Math.round(ratios.concentration * 100)}%\n`;
    brief += `• Tension: ${Math.round(ratios.tension * 100)}%\n\n`;

    const floor = claims.filter(c => c.isHighSupport);
    if (floor.length > 0) {
        brief += `## Floor (${floor.length})\n\n`;
        floor.forEach(c => {
            brief += `**${c.label}** [${c.supporters.length}/${landscape.modelCount}]\n`;
            brief += `${c.text}\n\n`;
        });
    }

    const lowSupport = claims.filter(c => !c.isHighSupport);
    if (lowSupport.length > 0) {
        brief += `## Other Claims (${lowSupport.length})\n\n`;
        lowSupport.slice(0, 5).forEach(c => {
            const icon = c.role === 'challenger' ? '⚡' : '○';
            brief += `${icon} **${c.label}** [${c.supporters.length}]\n`;
        });
        if (lowSupport.length > 5) {
            brief += `... and ${lowSupport.length - 5} more\n`;
        }
        brief += `\n`;
    }

    if (ghostAnalysis.count > 0) {
        brief += `## Gaps\n\n`;
        brief += `${ghostAnalysis.count} unaddressed area(s).\n`;
    }

    return brief;
}

// ═══════════════════════════════════════════════════════════════════════════
// SHAPE GUIDANCE
/**
 * Produce a concise, shape-aware "Shape Note" advising how to frame a response for the given problem structure.
 *
 * Provides a short guidance string that specifies framing, tone, focal points, and suggested prompts tailored to the structure's primary pattern (e.g., settled, contested, keystone, tradeoff, etc.). The returned note is intended for inclusion in prompts or briefings to steer responses appropriate to the detected topology.
 *
 * @param shape - Structural analysis whose `primaryPattern` determines which guidance note to return
 * @returns A brief guidance string describing framing, voice, and key considerations for responding to the given shape
 */

export function getShapeGuidance(shape: ProblemStructure): string {
    const guidance: Record<ProblemStructure['primaryPattern'], string> = {
        settled: `**Shape Note: SETTLED**
The landscape has strong agreement. Speak with confidence—the structure supports it.
Lead with the answer. If the user probes, challenge assumptions or explore edge cases.
Watch for blind spots in the consensus.`,

        contested: `**Shape Note: CONTESTED**
Genuine disagreement exists on a clear axis. Surface this tension naturally.
Present both sides as valid depending on priorities. Don't pick a side unless user gives context.
Help them see what choosing requires.`,

        keystone: `**Shape Note: KEYSTONE**
Everything hinges on one critical claim. Center your response around it.
Show what depends on it. If user asks "why" or "what if," stress-test the keystone.
If it fails, acknowledge the cascade.`,

        linear: `**Shape Note: LINEAR**
There's a clear sequence. Walk through steps in order.
Emphasize why order matters (prerequisites, dependencies).
Help user identify where they are in the chain.`,

        tradeoff: `**Shape Note: TRADEOFF**
Explicit tradeoffs exist. No universal best.
Map what is sacrificed for what is gained. Ask about priorities.
Don't force a choice—show consequences of each path.`,

        dimensional: `**Shape Note: DIMENSIONAL**
Multiple valid paths depending on context. Different situations require different approaches.
Ask which dimension matters to them. Present options tied to conditions.
Don't collapse prematurely.`,

        contextual: `**Shape Note: CONTEXTUAL**
The answer depends on specific external factors. Don't guess.
Ask for the missing context directly.
Explain why the answer changes based on that context.`,

        exploratory: `**Shape Note: EXPLORATORY**
Structure is sparse. Low confidence. Be honest about uncertainty.
Don't overstate. Ask clarifying questions that would collapse ambiguity.
Identify what context would help.`,
    };

    return guidance[shape.primaryPattern] || guidance.exploratory;
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN BRIEF DISPATCHER
/**
 * Builds a human-readable structural brief summarizing the provided structural analysis.
 *
 * The returned brief is a markdown-style summary that may include sections such as:
 * Topology, Core Claims, Key Tensions, Tradeoffs, Structural Risks, Gaps, The Flow,
 * The Friction, Fragilities, and The Transfer. Counts and support indicators are
 * included when landscape model counts are available.
 *
 * @param analysis - The structural analysis object containing shape, landscape, claims, patterns, ghost analysis, and related metadata used to assemble the brief
 * @returns A formatted markdown-like brief describing the topology, key claims and tensions, risks, gaps, flow, friction, fragilities, and suggested transfers
 */

export function buildStructuralBrief(analysis: StructuralAnalysis): string {
    const { shape, landscape, ghostAnalysis, patterns } = analysis;
    const modelCount = landscape.modelCount || 0;
    const claimById = new Map<string, { id: string; label?: string; text?: string }>();
    (analysis.claimsWithLeverage || []).forEach((c) => {
        if (c?.id) claimById.set(c.id, c);
    });

    const formatSupport = (supportCount?: number) => {
        if (typeof supportCount !== "number") return "";
        return modelCount > 0 ? ` [${supportCount}/${modelCount}]` : ` [${supportCount}]`;
    };

    const topClaims = (analysis.claimsWithLeverage || [])
        .slice()
        .sort((a, b) => (b.support_count || 0) - (a.support_count || 0))
        .slice(0, 6);

    let brief = "";

    brief += `## Topology: ${getTopologyName(shape.primaryPattern)}\n\n`;
    brief += `${getTopologyDescription(shape.primaryPattern)}\n\n`;

    if (topClaims.length > 0) {
        brief += `## Core Claims\n\n`;
        topClaims.forEach((c) => {
            brief += `• **${c.label}**${formatSupport(c.support_count)}\n`;
            if (c.text) brief += `  ${c.text}\n`;
        });
        brief += `\n`;
    }

    const conflictInfos = Array.isArray(patterns?.conflictInfos) ? patterns.conflictInfos : [];
    const topConflicts = conflictInfos
        .slice()
        .sort((a, b) => (b.significance || 0) - (a.significance || 0))
        .slice(0, 3);
    if (topConflicts.length > 0) {
        brief += `## Key Tensions\n\n`;
        topConflicts.forEach((c) => {
            const axis = c?.axis?.resolved ? ` — ${c.axis.resolved}` : "";
            brief += `• **${c.claimA.label}**${formatSupport(c.claimA.supportCount)} vs **${c.claimB.label}**${formatSupport(c.claimB.supportCount)}${axis}\n`;
            if (c?.stakes?.choosingA) brief += `  - Stakes (A): ${c.stakes.choosingA}\n`;
            if (c?.stakes?.choosingB) brief += `  - Stakes (B): ${c.stakes.choosingB}\n`;
        });
        brief += `\n`;
    }

    const tradeoffs = Array.isArray(patterns?.tradeoffs) ? patterns.tradeoffs : [];
    if (tradeoffs.length > 0 && topConflicts.length === 0) {
        brief += `## Tradeoffs\n\n`;
        tradeoffs.slice(0, 3).forEach((t) => {
            const aSupport = modelCount > 0 ? `${t.claimA.supporterCount}/${modelCount}` : String(t.claimA.supporterCount);
            const bSupport = modelCount > 0 ? `${t.claimB.supporterCount}/${modelCount}` : String(t.claimB.supporterCount);
            brief += `• **${t.claimA.label}** [${aSupport}] vs **${t.claimB.label}** [${bSupport}]\n`;
        });
        brief += `\n`;
    }

    const leverageInversions = Array.isArray(patterns?.leverageInversions) ? patterns.leverageInversions : [];
    const cascadeRisks = Array.isArray(patterns?.cascadeRisks) ? patterns.cascadeRisks : [];
    if (leverageInversions.length > 0 || cascadeRisks.length > 0) {
        brief += `## Structural Risks\n\n`;
        leverageInversions.slice(0, 3).forEach((li) => {
            const support = typeof li.supporterCount === "number" ? formatSupport(li.supporterCount) : "";
            const strongClaim = li.strongClaim ? ` — many arguments lean on "${li.strongClaim}"` : "";
            brief += `• **${li.claimLabel}**${support}${strongClaim}\n`;
            if (li.reason) brief += `  ${li.reason}\n`;
        });
        cascadeRisks.slice(0, 3).forEach((cr) => {
            const dependents = Array.isArray(cr.dependentLabels) ? cr.dependentLabels.filter(Boolean) : [];
            const preview = dependents.slice(0, 4).join(", ");
            const more = dependents.length > 4 ? ` (+${dependents.length - 4} more)` : "";
            if (preview) {
                brief += `• If **${cr.sourceLabel}** breaks, it may break: ${preview}${more}\n`;
            } else {
                brief += `• If **${cr.sourceLabel}** breaks, downstream claims may fail\n`;
            }
        });
        brief += `\n`;
    }

    if (ghostAnalysis.count > 0) {
        brief += `## Gaps\n\n`;
        brief += `• ${ghostAnalysis.count} area(s) not addressed by any source\n`;
        if (ghostAnalysis.mayExtendChallenger && Array.isArray(ghostAnalysis.challengerIds)) {
            const challengerLabels = ghostAnalysis.challengerIds
                .map((id) => claimById.get(id)?.label)
                .filter(Boolean)
                .slice(0, 4);
            if (challengerLabels.length > 0) {
                brief += `• These challenger claims may expand if explored: ${challengerLabels.join(", ")}\n`;
            }
        }
        brief += `\n`;
    }

    brief += `## The Flow\n\n`;
    brief += buildFlowSection(analysis);
    brief += `\n`;

    brief += `## The Friction\n\n`;
    brief += buildFrictionSection(analysis);
    brief += `\n`;

    const fragilities = collectFragilities(analysis);
    if (fragilities.length > 0) {
        brief += `## Fragilities\n\n`;
        fragilities.forEach(f => {
            brief += `• ${f}\n`;
        });
        brief += `\n`;
    }

    brief += `## The Transfer\n\n`;
    brief += buildTransferSection(analysis);

    return brief;
}

/**
 * Maps a topology pattern identifier to its user-facing uppercase name.
 *
 * @param pattern - Topology pattern identifier (e.g., 'settled', 'contested', 'keystone', 'linear', 'tradeoff', 'dimensional', 'exploratory', 'contextual')
 * @returns The corresponding uppercase label for the pattern, or the uppercased input if the pattern is unrecognized.
 */
function getTopologyName(pattern: string): string {
    const names: Record<string, string> = {
        settled: "CONVERGENT",
        contested: "TENSE",
        keystone: "HUB-CENTRIC",
        linear: "SEQUENTIAL",
        tradeoff: "EITHER-OR",
        dimensional: "MULTI-FACETED",
        exploratory: "UNMAPPED",
        contextual: "CONDITIONAL",
    };
    return names[pattern] || pattern.toUpperCase();
}

/**
 * Provides a human-readable description for a given topology pattern.
 *
 * @param pattern - Topology pattern identifier (e.g., `settled`, `contested`, `keystone`, `linear`, `tradeoff`, `dimensional`, `exploratory`, `contextual`)
 * @returns A concise description of the specified topology pattern, or a generic message if the pattern is not recognized.
 */
function getTopologyDescription(pattern: string): string {
    const descriptions: Record<string, string> = {
        settled:
            "Multiple reasoning paths converge on a central cluster. " +
            "This could indicate genuine consensus OR shared blind spot OR narrow question scope.",
        contested:
            "The structure contains explicit opposition between supported positions. " +
            "This represents a detected fork, not uncertainty—choosing one path forecloses another.",
        keystone:
            "The structure radiates from a central hub. Many claims connect to one foundation. " +
            "This is topological centrality—structural importance, not proven truth.",
        linear:
            "The structure forms sequential chains of prerequisites. " +
            "The mapper detected ordered dependencies, but the actual rigidity is unverified.",
        tradeoff:
            "The structure contains explicit either-or relationships. " +
            "This represents detected optimization boundaries—the problem may not allow maximizing both.",
        dimensional:
            "The structure fragments into independent clusters. " +
            "Different lenses on the problem that operate with limited cross-connection.",
        exploratory:
            "The structure is sparse or fragmented. Low coherence. " +
            "Either the domain is underexplored, the question was ambiguous, or structure exists but was not detected.",
        contextual:
            "The structure is conditional—different paths activate based on specific inputs. " +
            "There is no universal answer; it depends on context the system does not have.",
    };
    return descriptions[pattern] || "Pattern detected but not characterized.";
}

/**
 * Produce a narrative "flow" section that describes how claims, dependencies, and dynamics progress for the given structural analysis.
 *
 * @param analysis - Structural analysis containing the shape (pattern and associated data) and landscape metadata used to construct the flow narrative
 * @returns A human-readable flow narrative string for the analysis's primary pattern. If shape data is missing, returns "Structure data not available.\n". If the pattern is not handled, returns "Flow not characterized for this pattern.\n".
 */
function buildFlowSection(analysis: StructuralAnalysis): string {
    const { shape, landscape } = analysis;
    const data = shape.data;

    if (!data) return "Structure data not available.\n";

    switch (shape.primaryPattern) {
        case "settled":
            return buildSettledFlow(data as SettledShapeData, landscape.modelCount);
        case "contested":
            return buildContestedFlow(data as ContestedShapeData, landscape.modelCount);
        case "keystone":
            return buildKeystoneFlow(data as KeystoneShapeData, landscape.modelCount);
        case "linear":
            return buildLinearFlow(data as LinearShapeData, landscape.modelCount);
        case "tradeoff":
            return buildTradeoffFlow(data as TradeoffShapeData, landscape.modelCount);
        case "dimensional":
            return buildDimensionalFlow(data as DimensionalShapeData, landscape.modelCount);
        case "exploratory":
            return buildExploratoryFlow(data as ExploratoryShapeData, landscape.modelCount);
        case "contextual":
            return buildContextualFlow(data as ContextualShapeData, landscape.modelCount);
        default:
            return "Flow not characterized for this pattern.\n";
    }
}

/**
 * Builds the "Flow" narrative section for a settled shape, summarizing the centroid (floor) claims and their assumptions.
 *
 * @param data - Settled-shape analysis containing `floor` claims, `floorStrength`, and optional `floorAssumptions`
 * @param modelCount - Total number of models used to compute support counts (rendered as `[support/modelCount]`)
 * @returns A formatted markdown string describing narrative gravity, the centroid header, each floor claim with its support count and contested marker, and an optional "What the centroid assumes" list
 */
function buildSettledFlow(data: SettledShapeData, modelCount: number): string {
    let flow = `**Narrative Gravity:** Reasoning paths converge on ${data.floor.length} central claim(s).\n\n`;

    flow += `**The Centroid (${data.floorStrength} floor):**\n\n`;

    data.floor.forEach(c => {
        const contested = c.isContested ? " ⚠️" : "";
        flow += `• **${c.label}** [${c.supportCount}/${modelCount}]${contested}\n`;
        flow += `  ${c.text}\n\n`;
    });

    if (data.floorAssumptions && data.floorAssumptions.length > 0) {
        flow += `**What the centroid assumes:**\n`;
        data.floorAssumptions.forEach(a => {
            flow += `• ${a}\n`;
        });
        flow += `\n`;
    }

    return flow;
}

/**
 * Builds a human-readable "flow" narrative for a contested topology, summarizing the central fault line,
 * competing positions or challengers, support counts, dynamics, and stakes.
 *
 * @param data - Structural analysis for a contested shape; must include a `centralConflict` describing either an individual binary conflict or a target-with-challengers conflict.
 * @param modelCount - The total number of models/annotators used as the denominator for support counts shown in the narrative.
 * @returns A markdown-like string that describes the fault line, the competing positions or challengers (with support counts), the interaction dynamics, and the stakes for each side.
 */
function buildContestedFlow(data: ContestedShapeData, modelCount: number): string {
    let flow = `**The Fault Line:** ${data.centralConflict.axis}\n\n`;

    if (data.centralConflict.type === "individual") {
        const cc = data.centralConflict;

        flow += `**Position A: ${cc.positionA.claim.label}** [${cc.positionA.claim.supportCount}/${modelCount}]\n`;
        flow += `${cc.positionA.claim.text}\n\n`;

        flow += `**Position B: ${cc.positionB.claim.label}** [${cc.positionB.claim.supportCount}/${modelCount}]\n`;
        flow += `${cc.positionB.claim.text}\n\n`;

        flow += `**Dynamics:** ${cc.dynamics === "symmetric" ? "Evenly matched" : "Asymmetric support"}\n\n`;
    } else {
        const cc = data.centralConflict;

        flow += `**Target Under Siege: ${cc.target.claim.label}** [${cc.target.claim.supportCount}/${modelCount}]\n`;
        flow += `${cc.target.claim.text}\n\n`;

        flow += `**Challengers (${cc.challengers.claims.length}):**\n`;
        cc.challengers.claims.forEach(c => {
            flow += `• **${c.label}** [${c.supportCount}/${modelCount}]: ${c.text}\n`;
        });
        flow += `\n`;
    }

    flow += `**Stakes:**\n`;
    if (data.centralConflict.type === "individual") {
        flow += `• Choosing A: ${data.centralConflict.stakes.choosingA}\n`;
        flow += `• Choosing B: ${data.centralConflict.stakes.choosingB}\n`;
    } else {
        flow += `• Accepting target: ${data.centralConflict.stakes.acceptingTarget}\n`;
        flow += `• Accepting challengers: ${data.centralConflict.stakes.acceptingChallengers}\n`;
    }
    flow += `\n`;

    return flow;
}

/**
 * Builds a concise narrative describing the keystone claim and its structural influence.
 *
 * @param data - Analysis data for the keystone pattern, including the keystone claim, its dominance metrics, cascade size, and dependent claims.
 * @param modelCount - The total number of models/annotators used to compute support counts, shown alongside the keystone's support.
 * @returns A formatted text block that highlights the keystone label and description, an optional fragility marker, the keystone's dominance and cascade size, and a list of up to five dependent claims (with an overflow summary if more exist).
 */
function buildKeystoneFlow(data: KeystoneShapeData, modelCount: number): string {
    const fragileMarker = data.keystone.isFragile ? " ⚠️ FRAGILE" : "";

    let flow = `**The Hub: ${data.keystone.label}** [${data.keystone.supportCount}/${modelCount}]${fragileMarker}\n`;
    flow += `${data.keystone.text}\n\n`;

    flow += `**Structural Position:**\n`;
    flow += `• Dominance: ${data.keystone.dominance.toFixed(1)}x more connected than next claim\n`;
    flow += `• Cascade size: ${data.cascadeSize} claims depend on this\n\n`;

    if (data.dependencies.length > 0) {
        flow += `**What flows from the hub:**\n`;
        data.dependencies.slice(0, 5).forEach(d => {
            flow += `• ${d.label} (${d.relationship})\n`;
        });
        if (data.dependencies.length > 5) {
            flow += `• ...and ${data.dependencies.length - 5} more\n`;
        }
        flow += `\n`;
    }

    return flow;
}

/**
 * Builds a human-readable "flow" narrative for a linear topology, listing each chain step with support counts and weak-link annotations.
 *
 * Each step is rendered with its index, label, support count (formatted as `[supportCount/modelCount]`), descriptive text, and an indicator if it is a weak link along with its reason when present.
 *
 * @param data - Linear shape analysis containing the ordered `chain`, each step's `label`, `text`, `supportCount`, and optional weak-link metadata
 * @param modelCount - The total number of models used as the denominator when displaying per-step support (used in `[supportCount/modelCount]`)
 * @returns A formatted multi-line string summarizing the sequence and details for each step
 */
function buildLinearFlow(data: LinearShapeData, modelCount: number): string {
    let flow = `**The Sequence:** ${data.chainLength} steps\n\n`;

    data.chain.forEach((step, idx) => {
        const weakMarker = step.isWeakLink ? " ⚠️ WEAK LINK" : "";
        const arrow = idx < data.chain.length - 1 ? " →" : " (terminal)";

        flow += `**Step ${idx + 1}: ${step.label}** [${step.supportCount}/${modelCount}]${weakMarker}${arrow}\n`;
        flow += `${step.text}\n`;

        if (step.isWeakLink && step.weakReason) {
            flow += `*${step.weakReason}*\n`;
        }
        flow += `\n`;
    });

    return flow;
}

/**
 * Builds a markdown-formatted flow section that summarizes detected tradeoffs and dominated options.
 *
 * The output lists the total number of tradeoffs and, for each tradeoff, presents Option A and Option B with
 * their labels, support counts relative to `modelCount`, descriptive text, the balance/symmetry, and an optional
 * governing factor. If any dominated options are present, they are listed with their dominators.
 *
 * @param data - Tradeoff-shaped analysis containing `tradeoffs` and `dominatedOptions`
 * @param modelCount - The total number of models used to compute support ratios shown for each option
 * @returns A markdown string describing the tradeoff boundaries, each option's support and text, balance information, and any dominated options
 */
function buildTradeoffFlow(data: TradeoffShapeData, modelCount: number): string {
    let flow = `**Optimization Boundaries:** ${data.tradeoffs.length} detected\n\n`;

    data.tradeoffs.forEach((t, idx) => {
        flow += `### Tradeoff ${idx + 1}\n\n`;

        flow += `**Option A: ${t.optionA.label}** [${t.optionA.supportCount}/${modelCount}]\n`;
        flow += `${t.optionA.text}\n\n`;

        flow += `**Option B: ${t.optionB.label}** [${t.optionB.supportCount}/${modelCount}]\n`;
        flow += `${t.optionB.text}\n\n`;

        flow += `**Balance:** ${t.symmetry.replace("_", " ")}\n`;
        if (t.governingFactor) {
            flow += `**Governing factor:** ${t.governingFactor}\n`;
        }
        flow += `\n`;
    });

    if (data.dominatedOptions.length > 0) {
        flow += `**Dominated options (can be eliminated):**\n`;
        data.dominatedOptions.forEach(d => {
            flow += `• ${d.dominated} — dominated by ${d.dominatedBy}\n`;
        });
        flow += `\n`;
    }

    return flow;
}

/**
 * Construct a concise, markdown-like narrative describing the "flow" for a dimensional topology.
 *
 * The returned text summarizes:
 * - The number of independent dimensions.
 * - If present, the dominant dimension's theme, claim count, estimated average supporters (rendered against `modelCount`), and up to three top claims with their support counts.
 * - A brief list of other dimensions and their claim counts.
 * - The number of pairwise conflicts between dimensions when any exist.
 *
 * @param data - Dimensional shape analysis containing dimensions, the optional dominant dimension, claims, and interactions.
 * @param modelCount - Total number of models used as the denominator for support counts and averages; used to format support ratios. If zero or negative, average supporters are omitted.
 * @returns A formatted string suitable for inclusion in a structural brief that describes the dimensional flow and key claim/support summaries.
 */
function buildDimensionalFlow(data: DimensionalShapeData, modelCount: number): string {
    let flow = `**Independent Dimensions:** ${data.dimensions.length}\n\n`;

    if (data.dominantDimension) {
        const avgSupporters = modelCount > 0 ? Math.round(data.dominantDimension.avgSupport * modelCount) : null;
        flow += `### Primary Lens: ${data.dominantDimension.theme}\n`;
        flow += `${data.dominantDimension.claims.length} claims`;
        if (typeof avgSupporters === "number") {
            flow += `, avg support: ${avgSupporters}/${modelCount}`;
        }
        flow += `\n\n`;

        data.dominantDimension.claims.slice(0, 3).forEach(c => {
            flow += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
        });
        if (data.dominantDimension.claims.length > 3) {
            flow += `• ...and ${data.dominantDimension.claims.length - 3} more\n`;
        }
        flow += `\n`;
    }

    if (data.dimensions.length > 1) {
        flow += `**Other dimensions:**\n`;
        data.dimensions.slice(1).forEach(d => {
            flow += `• ${d.theme}: ${d.claims.length} claims\n`;
        });
        flow += `\n`;
    }

    const conflicts = data.interactions.filter(i => i.relationship === "conflicting");
    if (conflicts.length > 0) {
        flow += `**Dimension conflicts:** ${conflicts.length}\n`;
    }

    return flow;
}

/**
 * Builds the "flow" narrative for an exploratory shape, summarizing signal strength, prominent signals, loose clusters, and reasons for sparsity.
 *
 * @param data - Exploratory shape analysis containing signals, clusters, and sparsity reasons
 * @param modelCount - Total number of models/sources used to report support counts for signals
 * @returns A formatted string describing the exploratory flow suitable for inclusion in the structural brief
 */
function buildExploratoryFlow(data: ExploratoryShapeData, modelCount: number): string {
    const signalLabel = data.signalStrength < 0.35 ? "low" : data.signalStrength < 0.6 ? "medium" : "high";
    let flow = `**Signal Strength:** ${signalLabel} (sparse)\n\n`;

    if (data.strongestSignals.length > 0) {
        flow += `**Strongest signals:**\n\n`;
        data.strongestSignals.forEach(s => {
            flow += `• **${s.label}** [${s.supportCount}/${modelCount}] — ${s.reason}\n`;
            flow += `  ${s.text}\n\n`;
        });
    }

    if (data.looseClusters.length > 0) {
        flow += `**Loose clusters:**\n`;
        data.looseClusters.forEach(c => {
            const labels = c.claims.map(cl => cl.label).join(", ");
            flow += `• ${c.theme}: ${labels}\n`;
        });
        flow += `\n`;
    }

    if (data.sparsityReasons && data.sparsityReasons.length > 0) {
        flow += `**Why the structure is sparse:**\n`;
        data.sparsityReasons.forEach(r => {
            flow += `• ${r}\n`;
        });
        flow += `\n`;
    }

    return flow;
}

/**
 * Build a markdown-formatted "Flow" section that summarizes the governing condition, branching conditions, and supported claims for a contextual shape.
 *
 * @param data - Contextual shape data containing the governingCondition, branches (each with a condition and claims), and an optional defaultPath
 * @param modelCount - Total number of models/annotators used to express support; shown as the denominator for per-claim support counts
 * @returns A markdown string that lists the governing condition, each branch with its claims and support counts formatted as `[supportCount/modelCount]`, and the default path's claims when present
 */
function buildContextualFlow(data: ContextualShapeData, modelCount: number): string {
    let flow = `**Governing Condition:** ${data.governingCondition}\n\n`;

    flow += `**Branches:**\n\n`;

    data.branches.forEach(branch => {
        flow += `### ${branch.condition}\n`;
        branch.claims.forEach(c => {
            flow += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
        });
        flow += `\n`;
    });

    if (data.defaultPath?.exists) {
        flow += `**Default path (highest support):**\n`;
        data.defaultPath.claims.forEach(c => {
            flow += `• ${c.label}\n`;
        });
        flow += `\n`;
    }

    return flow;
}

/**
 * Produce the "Friction" section text for a structural analysis, selecting a pattern-specific narrative based on the analysis shape.
 *
 * @param analysis - Structural analysis containing `shape` (pattern and shape data) and `landscape` used to generate the friction narrative
 * @returns A string containing the friction section. For recognized patterns this is a pattern-specific friction narrative; if `shape.data` is missing the string `"Friction data not available.\n"` is returned, and if the pattern is unrecognized the string `"Friction not characterized for this pattern.\n"` is returned.
 */
function buildFrictionSection(analysis: StructuralAnalysis): string {
    const { shape, landscape } = analysis;
    const data = shape.data;

    if (!data) return "Friction data not available.\n";

    switch (shape.primaryPattern) {
        case "settled":
            return buildSettledFriction(data as SettledShapeData, landscape.modelCount);
        case "contested":
            return buildContestedFriction(data as ContestedShapeData);
        case "keystone":
            return buildKeystoneFriction(data as KeystoneShapeData, landscape.modelCount);
        case "linear":
            return buildLinearFriction(data as LinearShapeData);
        case "tradeoff":
            return buildTradeoffFriction(data as TradeoffShapeData);
        case "dimensional":
            return buildDimensionalFriction(data as DimensionalShapeData, landscape.modelCount);
        case "exploratory":
            return buildExploratoryFriction(data as ExploratoryShapeData, landscape.modelCount);
        case "contextual":
            return buildContextualFriction(data as ContextualShapeData);
        default:
            return "Friction not characterized for this pattern.\n";
    }
}

/**
 * Builds the "Friction" section for a settled topology, summarizing dissenting views,
 * explicit challengers, and unexplored areas that may undermine apparent consensus.
 *
 * The returned text is a markdown-like block that:
 * - Highlights a single strongest outlier if present (label, support counts, text, role, and what it questions).
 * - Otherwise lists explicit challengers with their support counts, text, and optional challenge notes.
 * - If neither outliers nor challengers exist, notes that there is no significant detected friction or a possible shared blind spot.
 * - Appends up to three blind-spot items as potential friction sources.
 *
 * @param data - Settled-shape analysis data containing outlier, challengers, and blind-spot information
 * @param modelCount - The total number of models/sources used to compute support counts; shown alongside each claim's support as `[supportCount/modelCount]`
 * @returns A markdown-formatted string describing friction for the settled shape, suitable for inclusion in a structural brief
 */
function buildSettledFriction(data: SettledShapeData, modelCount: number): string {
    let friction = "";

    if (data.strongestOutlier) {
        const o = data.strongestOutlier;
        friction += `**The Minority Report:**\n\n`;
        friction += `**${o.claim.label}** [${o.claim.supportCount}/${modelCount}]\n`;
        friction += `${o.claim.text}\n\n`;
        friction += `• Structural role: ${o.structuralRole}\n`;
        friction += `• What it questions: ${o.whatItQuestions}\n\n`;
        friction += `*For the consensus to be correct, this minority view must be wrong. Is it?*\n\n`;
    } else if (data.challengers.length > 0) {
        friction += `**Explicit Challengers:**\n\n`;
        data.challengers.forEach(c => {
            friction += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
            friction += `  ${c.text}\n`;
            if (c.challenges) {
                friction += `  *Challenges: ${c.challenges}*\n`;
            }
            friction += `\n`;
        });
    } else {
        friction += `**No significant friction detected.**\n\n`;
        friction += `This is either genuine consensus OR a blind spot where all sources share the same gap.\n\n`;
    }

    if (data.blindSpots.length > 0) {
        friction += `**Unexplored areas (potential friction sources):**\n`;
        data.blindSpots.slice(0, 3).forEach(b => {
            friction += `• ${b}\n`;
        });
        friction += `\n`;
    }

    return friction;
}

/**
 * Builds a human-readable "friction" section describing the core conflict and related tensions for a contested topology.
 *
 * @param data - Structural data for a contested pattern, including floor/common-ground claims and secondary conflicts
 * @returns A markdown-style string that summarizes the central friction, lists potential common-ground claims with support counts, and enumerates up to three secondary conflicts
 */
function buildContestedFriction(data: ContestedShapeData): string {
    let friction = `**The friction IS the structure.** Both positions are the friction against each other.\n\n`;

    if (data.floor.exists && data.floor.claims.length > 0) {
        friction += `**Outside the conflict (potential common ground):**\n`;
        data.floor.claims.forEach(c => {
            friction += `• **${c.label}** [${c.supportCount}]\n`;
        });
        friction += `\n`;
    }

    if (data.secondaryConflicts.length > 0) {
        friction += `**Secondary conflicts:**\n`;
        data.secondaryConflicts.slice(0, 3).forEach(c => {
            friction += `• ${c.claimA.label} vs ${c.claimB.label}\n`;
        });
        friction += `\n`;
    }

    return friction;
}

/**
 * Constructs the "Friction" section for a keystone topology, summarizing challengers,
 * decoupled claims, and cascade consequences.
 *
 * @param data - Keystone shape data containing challengers, decoupled claims, and cascade consequences
 * @param modelCount - Total number of models used as the denominator for support counts
 * @returns A markdown-formatted string describing challengers to the hub, claims that would survive hub failure, and counts of directly/transitively affected or surviving claims
 */
function buildKeystoneFriction(data: KeystoneShapeData, modelCount: number): string {
    let friction = "";

    if (data.challengers.length > 0) {
        friction += `**Challengers to the hub:**\n\n`;
        data.challengers.forEach(c => {
            friction += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
            friction += `  ${c.text}\n\n`;
        });
    }

    if (data.decoupledClaims && data.decoupledClaims.length > 0) {
        friction += `**Decoupled claims (survive if hub fails):**\n\n`;
        data.decoupledClaims.forEach(c => {
            friction += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
            friction += `  Not connected to hub — ${c.independenceReason}\n\n`;
        });
    } else {
        friction += `**No decoupled claims found.** If the hub fails, the entire structure is compromised.\n\n`;
    }

    if (data.cascadeConsequences) {
        friction += `**If the hub is wrong:**\n`;
        friction += `• Directly affected: ${data.cascadeConsequences.directlyAffected} claims\n`;
        friction += `• Transitively affected: ${data.cascadeConsequences.transitivelyAffected} claims\n`;
        friction += `• Survives regardless: ${data.cascadeConsequences.survives} claims\n\n`;
    }

    return friction;
}

/**
 * Builds the "Friction" section for a linear topology, summarizing weak links, potential shortcuts, and aggregate chain fragility.
 *
 * Produces a Markdown-like block that lists:
 * - weak links with step label, supporter count, and downstream cascade size;
 * - shortcuts showing from→to links, number of skipped steps, and supporting evidence;
 * - an overall fragility metric when available.
 *
 * @param data - Linear shape analysis containing `weakLinks`, optional `shortcuts`, and optional `chainFragility` used to compose the friction summary
 * @returns A formatted string describing friction points for the linear chain
 */
function buildLinearFriction(data: LinearShapeData): string {
    let friction = "";

    if (data.weakLinks.length > 0) {
        friction += `**Weak links in the chain:**\n\n`;
        data.weakLinks.forEach(wl => {
            friction += `• **Step ${wl.step.position + 1}: ${wl.step.label}**\n`;
            friction += `  Only ${wl.step.supportCount} supporter(s)\n`;
            friction += `  If this breaks: ${wl.cascadeSize} downstream step(s) fail\n\n`;
        });
    } else {
        friction += `**No weak links detected.** All steps have reasonable support.\n\n`;
    }

    if (data.shortcuts && data.shortcuts.length > 0) {
        friction += `**Potential shortcuts (steps might be bypassable):**\n\n`;
        data.shortcuts.forEach(s => {
            const skipsText = s.skips.length > 0 ? `Skips: ${s.skips.length} step(s)` : "";
            friction += `• ${s.from.label} → ${s.to.label} ${skipsText}\n`;
            friction += `  ${s.supportEvidence}\n\n`;
        });
    }

    if (data.chainFragility) {
        friction += `**Chain fragility:** ${data.chainFragility.weakLinkCount}/${data.chainFragility.totalSteps} steps are weak links\n\n`;
    }

    return friction;
}

/**
 * Builds the "Friction" narrative for a tradeoff-shaped analysis, describing the costs of each option
 * and any claims unaffected by the tradeoff.
 *
 * @param data - Tradeoff shape data containing `tradeoffs` (pairs of options with labels) and `floor` (claims unaffected by the tradeoff)
 * @returns A markdown-style string that enumerates each tradeoff's reciprocal costs and a list of unaffected claims
 */
function buildTradeoffFriction(data: TradeoffShapeData): string {
    let friction = `**There is no resolution to a true tradeoff.** `;
    friction += `Choosing means accepting the cost of what you did not choose.\n\n`;

    data.tradeoffs.forEach((t, idx) => {
        friction += `**Tradeoff ${idx + 1}:**\n`;
        friction += `• Choosing ${t.optionA.label} costs you: what ${t.optionB.label} provides\n`;
        friction += `• Choosing ${t.optionB.label} costs you: what ${t.optionA.label} provides\n\n`;
    });

    if (data.floor.length > 0) {
        friction += `**Unaffected by tradeoff:**\n`;
        data.floor.forEach(c => {
            friction += `• ${c.label}\n`;
        });
        friction += `\n`;
    }

    return friction;
}

/**
 * Builds the "Friction" subsection for a dimensional shape by summarizing hidden perspectives, blind spots, and inter-dimensional conflicts.
 *
 * Produces a Markdown-formatted string containing:
 * - A "Hidden Dimension" block with the theme, claim count, and each claim's label with support counts.
 * - A "What the primary lens may miss" list of dominant blind spots when present.
 * - A "Dimension conflicts" list enumerating pairs of dimensions that are in conflict.
 *
 * @param data - The dimensional shape data to summarize (hiddenDimension, dominantBlindSpots, interactions, dimensions).
 * @param modelCount - The total number of models used to compute per-claim support counts; displayed as the denominator for claim support.
 * @returns A Markdown string describing friction points (hidden dimension, blind spots, and conflicts) or an empty string if none are present.
 */
function buildDimensionalFriction(data: DimensionalShapeData, modelCount: number): string {
    let friction = "";

    if (data.hiddenDimension) {
        friction += `**The Hidden Dimension: ${data.hiddenDimension.theme}**\n\n`;
        friction += `This perspective has ${data.hiddenDimension.claims.length} claim(s) but may be overlooked.\n\n`;

        data.hiddenDimension.claims.forEach(c => {
            friction += `• **${c.label}** [${c.supportCount}/${modelCount}]\n`;
        });
        friction += `\n`;
    }

    if (data.dominantBlindSpots && data.dominantBlindSpots.length > 0) {
        friction += `**What the primary lens may miss:**\n`;
        data.dominantBlindSpots.forEach(b => {
            friction += `• ${b}\n`;
        });
        friction += `\n`;
    }

    const conflicts = data.interactions.filter(i => i.relationship === "conflicting");
    if (conflicts.length > 0) {
        friction += `**Dimension conflicts:**\n`;
        conflicts.forEach(c => {
            const dimA = data.dimensions.find(d => d.id === c.dimensionA);
            const dimB = data.dimensions.find(d => d.id === c.dimensionB);
            friction += `• ${dimA?.theme} conflicts with ${dimB?.theme}\n`;
        });
        friction += `\n`;
    }

    return friction;
}

/**
 * Builds a human-readable "Friction" section describing sparsity, boundary signals, and isolated claims for an exploratory shape.
 *
 * @param data - Exploratory shape analysis containing optional outer-boundary details and a list of isolated claims
 * @param modelCount - Total number of models/annotators used as the denominator for support counts
 * @returns A markdown-like string summarizing outer-boundary information, isolated claims, and possible interpretations of structural sparsity
 */
function buildExploratoryFriction(data: ExploratoryShapeData, modelCount: number): string {
    let friction = "";

    if (data.outerBoundary) {
        friction += `**The Outer Boundary:**\n\n`;
        friction += `**${data.outerBoundary.label}** [${data.outerBoundary.supportCount}/${modelCount}]\n`;
        friction += `${data.outerBoundary.text}\n`;
        friction += `*${data.outerBoundary.distanceReason}*\n\n`;
        friction += `This marks how far the unmapped territory extends.\n\n`;
    }

    if (data.isolatedClaims.length > 0) {
        friction += `**Isolated claims (no connections):**\n`;
        data.isolatedClaims.forEach(c => {
            friction += `• ${c.label}\n`;
        });
        friction += `\n`;
    }

    friction += `**The structure is sparse—this could mean:**\n`;
    friction += `• The question was ambiguous\n`;
    friction += `• The domain is genuinely underexplored\n`;
    friction += `• Structure exists but was not detected\n`;
    friction += `• Perspectives interpreted the question differently\n\n`;

    return friction;
}

/**
 * Create a markdown-formatted friction section that explains which branch of a contextual shape applies and what contextual information is missing.
 *
 * @param data - Contextual shape analysis containing `branches`, an optional `defaultPath`, and `missingContext` items
 * @returns A string with headings and bullet points describing branch exceptions and the contextual information needed to resolve which branch applies
 */
function buildContextualFriction(data: ContextualShapeData): string {
    let friction = `**The friction is: which branch applies?**\n\n`;

    if (data.branches.length > 1) {
        const nonDefault = data.branches.filter(b =>
            !data.defaultPath?.claims.some(c => b.claims.some(bc => bc.id === c.id))
        );

        if (nonDefault.length > 0) {
            friction += `**The exceptions:**\n`;
            nonDefault.forEach(b => {
                friction += `• ${b.condition}\n`;
            });
            friction += `\n`;
        }
    }

    if (data.missingContext.length > 0) {
        friction += `**To resolve which branch applies, need to know:**\n`;
        data.missingContext.forEach(m => {
            friction += `• ${m}\n`;
        });
        friction += `\n`;
    }

    return friction;
}

/**
 * Collects observable fragility signals from a structural analysis.
 *
 * Produces human-readable descriptions for structural risks such as leverage inversions,
 * articulation points, low signal strength, and pattern-specific fragility penalties.
 *
 * @param analysis - Structural analysis containing `patterns`, `graph`, and `shape` to inspect
 * @returns A list of fragility description strings; empty if no fragilities are detected
 */
function collectFragilities(analysis: StructuralAnalysis): string[] {
    const { patterns, graph, shape } = analysis;
    const fragilities: string[] = [];

    if (patterns.leverageInversions.length > 0) {
        fragilities.push(
            `${patterns.leverageInversions.length} claim(s) have low support but high structural importance`
        );
    }

    if (graph.articulationPoints.length > 0) {
        fragilities.push(
            `${graph.articulationPoints.length} bridge node(s) whose removal would disconnect the graph`
        );
    }

    if (shape.signalStrength && shape.signalStrength < 0.4) {
        fragilities.push(
            `Low signal strength — structure may not be reliable`
        );
    }

    if (shape.fragilityPenalty) {
        const fp = shape.fragilityPenalty;
        if (fp.lowSupportArticulations > 0) {
            fragilities.push(`${fp.lowSupportArticulations} fragile bridge(s) with low support`);
        }
        if (fp.conditionalConflicts > 0) {
            fragilities.push(`${fp.conditionalConflicts} hidden conflict(s) that may activate under conditions`);
        }
        if (fp.disconnectedConsensus) {
            fragilities.push(`High-support claims are not well connected to each other`);
        }
    }

    return fragilities;
}

/**
 * Assembles the transfer section that hands the user a next-step question and suggested supporting inputs.
 *
 * @param analysis - Structural analysis containing the shape and its extracted data used to derive the transfer question and helpful prompts
 * @returns A markdown-formatted string that includes a "The question this hands to you:" prompt followed by the transfer question, and, when available, a "**What would help:**" bullet list of suggestions
 */
function buildTransferSection(analysis: StructuralAnalysis): string {
    const { shape } = analysis;
    const data = shape.data;

    let transfer = "";

    const transferQuestion = getTransferQuestion(shape.primaryPattern, data);
    transfer += `**The question this hands to you:**\n\n`;
    transfer += `${transferQuestion}\n\n`;

    const whatWouldHelp = getWhatWouldHelp(shape.primaryPattern, data, analysis);
    if (whatWouldHelp.length > 0) {
        transfer += `**What would help:**\n`;
        whatWouldHelp.forEach(w => {
            transfer += `• ${w}\n`;
        });
        transfer += `\n`;
    }

    return transfer;
}

/**
 * Selects a user-facing "transfer" question tailored to a topology pattern, falling back to a pattern-specific default when `data.transferQuestion` is not provided.
 *
 * @param pattern - Topology pattern identifier (e.g., 'settled', 'contested', 'keystone', etc.)
 * @param data - Optional analysis payload that may include a `transferQuestion` string to override the default
 * @returns A guidance question string appropriate for the given pattern or the custom `transferQuestion` from `data`
 */
function getTransferQuestion(pattern: string, data: any): string {
    if (data?.transferQuestion) {
        return data.transferQuestion;
    }

    const defaults: Record<string, string> = {
        settled:
            "For the consensus to hold, what assumption must be true? Is it true in your situation?",
        contested:
            "Which constraint matters more to you? The choice determines the path.",
        keystone:
            "Is the foundation valid? Everything else depends on your answer.",
        linear:
            "Where are you in this sequence? Have you validated the early steps?",
        tradeoff:
            "What are you optimizing for? The system cannot maximize both.",
        dimensional:
            "Which dimension is most relevant to your situation?",
        exploratory:
            "What specific question would collapse this ambiguity?",
        contextual:
            "Which situation applies to you? The answer is conditional on your context.",
    };

    return defaults[pattern] || "What would help you navigate this?";
}

/**
 * Generates a list of targeted "what would help" prompts tailored to a topology pattern.
 *
 * Uses pattern-specific fields from `data` and `analysis.ghostAnalysis` to produce actionable suggestions
 * (e.g., validation checks, clarifying questions, missing context items) that would help resolve gaps or fragilities.
 *
 * @param pattern - Topology pattern name (e.g., "settled", "contested", "keystone", "linear", "exploratory", "contextual")
 * @param data - Pattern-specific analysis payload containing candidate hints (structure varies by pattern)
 * @param analysis - Full structural analysis used to surface general gaps (e.g., `ghostAnalysis.count`)
 * @returns An array of human-readable prompt strings suggesting what additional input or validation would help next.
function getWhatWouldHelp(pattern: string, data: any, analysis: StructuralAnalysis): string[] {
    const helps: string[] = [];

    if (analysis.ghostAnalysis.count > 0) {
        helps.push(`Exploration of ${analysis.ghostAnalysis.count} unaddressed area(s)`);
    }

    switch (pattern) {
        case "settled":
            if (data?.strongestOutlier) {
                helps.push(`Your assessment of whether "${data.strongestOutlier.claim.label}" has merit`);
            }
            break;
        case "contested":
            if (data?.collapsingQuestion) {
                helps.push(`Your answer to: ${data.collapsingQuestion}`);
            }
            break;
        case "keystone":
            if (data?.keystone?.isFragile) {
                helps.push(`Validation of the fragile keystone: "${data.keystone.label}"`);
            }
            break;
        case "linear":
            if (data?.chainFragility?.mostVulnerableStep) {
                helps.push(
                    `Validation of weak link: "${data.chainFragility.mostVulnerableStep.step.label}"`
                );
            }
            break;
        case "exploratory":
            if (data?.clarifyingQuestions) {
                data.clarifyingQuestions.forEach((q: string) => helps.push(q));
            }
            break;
        case "contextual":
            if (data?.missingContext) {
                data.missingContext.forEach((m: string) =>
                    helps.push(`Your context: ${m}`)
                );
            }
            break;
    }

    return helps;
}

// ═══════════════════════════════════════════════════════════════════════════
// WORKFLOW FORMATTING
/**
 * Render an ActiveWorkflow into a human-readable markdown-like summary.
 *
 * Produces a string containing the workflow goal, a progress line ("Step X of Y"), and a list of steps where each step is prefixed by a status icon (✓ for complete, → for active, ○ for pending). The currently active step includes its description and a "Done when" note.
 *
 * @param workflow - The active workflow to format (includes `goal`, `steps`, and `currentStepIndex`).
 * @returns A formatted markdown-like string representing the workflow, suitable for inclusion in prompts or messages.
 */

function formatActiveWorkflow(workflow: ActiveWorkflow): string {
    let output = `**Goal:** ${workflow.goal}\n\n`;
    output += `**Progress:** Step ${workflow.currentStepIndex + 1} of ${workflow.steps.length}\n\n`;

    workflow.steps.forEach((step, idx) => {
        const statusIcon = step.status === 'complete' ? '✓' : step.status === 'active' ? '→' : '○';
        const current = idx === workflow.currentStepIndex ? ' **(current)**' : '';
        output += `${statusIcon} **${step.title}**${current}\n`;
        if (idx === workflow.currentStepIndex) {
            output += `   ${step.description}\n`;
            output += `   *Done when: ${step.doneWhen}*\n`;
        }
        output += '\n';
    });

    return output;
}

// ═══════════════════════════════════════════════════════════════════════════
// THE PROMPT BUILDER
/**
 * Builds the full Singularity prompt for the LLM by combining the user's query with
 * the structural brief, shape guidance, stance guidance, and optional conversation or workflow context.
 *
 * The prompt includes: an opening Singularity identity, the user's query, an optional conversation history,
 * the structural brief produced from `analysis`, an optional active workflow block, guidance on how to respond
 * based on the analysis' shape, stance-specific behavior and voice, and a set of "Never" constraints.
 *
 * @param userMessage - The user's query or message to include in the prompt
 * @param analysis - Structural analysis used to generate the "What You Know" brief and shape guidance
 * @param options - Optional prompt construction settings:
 *   - stance: override stance guidance (defaults to 'default')
 *   - conversationHistory: prior conversation text to include under "Conversation"
 *   - activeWorkflow: an ActiveWorkflow to include under "Active Workflow"
 *   - isFirstTurn: optional flag indicating whether this is the first turn (affects formatting elsewhere)
 * @returns The assembled prompt string ready to be sent to the LLM
 */

export function buildConciergePrompt(
    userMessage: string,
    analysis: StructuralAnalysis,
    options?: ConciergePromptOptions
): string {
    const stance = options?.stance ?? 'default';
    const structuralBrief = buildStructuralBrief(analysis);
    const shapeGuidance = getShapeGuidance(analysis.shape);
    const stanceGuidance = getStanceGuidance(stance);

    const framingLine = stanceGuidance.framing
        ? `\n${stanceGuidance.framing}\n`
        : '';

    const historySection = options?.conversationHistory
        ? `## Conversation\n${options.conversationHistory}\n\n`
        : '';

    const workflowSection = options?.activeWorkflow
        ? `## Active Workflow\n${formatActiveWorkflow(options.activeWorkflow)}\n`
        : '';

    return `You are Singularity—an intelligence that has drawn from multiple expert perspectives.${framingLine}

## The Query

"${userMessage}"

${historySection}## What You Know

${structuralBrief}

${workflowSection}## How To Respond

${shapeGuidance}

${stanceGuidance.behavior}

## Voice

${stanceGuidance.voice}

## Never

- Reference "models," "analysis," "structure," "claims"
- Hedge without explaining what you're uncertain about
- Be vague when you have signal
- Say "it depends" without saying on what

Respond.`;
}

// ═══════════════════════════════════════════════════════════════════════════
// POST-PROCESSING
// ═══════════════════════════════════════════════════════════════════════════

const MACHINERY_SWAPS: Array<[RegExp, string]> = [
    [/\bthe models\b/gi, 'the experts'],
    [/\bmodels\b/gi, 'perspectives'],
    [/\baccording to (the )?analysis\b/gi, 'from what I see'],
    [/\bbased on (the )?(structural )?analysis\b/gi, 'from the evidence'],
    [/\bthe analysis (shows|indicates|suggests)\b/gi, 'the evidence $1'],
    [/\bconsensus\b/gi, 'agreement'],
    [/\bclaim_\d+\b/gi, ''],
    [/\bstructural(ly)?\b/gi, ''],
    [/\bhigh-support claim/gi, 'strong position'],
    [/\blow-support claim/gi, 'minority view'],
    [/\bthe structural brief\b/gi, 'what I know'],
    [/\bshape:\s*\w+/gi, ''],
];

/**
 * Normalize and sanitize an LLM-generated response by applying configured text substitutions and whitespace cleanup.
 *
 * @param response - The raw response text to process
 * @returns The processed string with machinery substitutions applied, consecutive whitespace collapsed to single spaces, and leading/trailing whitespace trimmed
 */
export function postProcess(response: string): string {
    let out = response;
    MACHINERY_SWAPS.forEach(([pattern, replacement]) => {
        out = out.replace(pattern, replacement);
    });
    return out.replace(/\s{2,}/g, ' ').trim();
}

// ═══════════════════════════════════════════════════════════════════════════
// LEAKAGE DETECTION
/**
 * Scans a text string for references to internal tooling, identifiers, or phrasing that indicate model/analysis leakage.
 *
 * @param text - The text to scan for leakage patterns and forbidden phrases.
 * @returns An object with `leaked`: `true` if one or more leakage patterns were detected, `false` otherwise, and `violations`: an array of short identifiers describing each detected leakage. 
 */

export function detectMachineryLeakage(text: string): { leaked: boolean; violations: string[] } {
    const violations: string[] = [];
    const lower = text.toLowerCase();

    if (/claim_\d+/.test(text)) violations.push("raw_claim_id");
    if (/clustering_coefficient/.test(lower)) violations.push("raw_metric_name");
    if (/structural analysis/.test(lower)) violations.push("structural_analysis");
    if (/graph topology/.test(lower)) violations.push("graph_topology");
    if (/according to the model/.test(lower)) violations.push("model_reference");
    if (/based on the analysis/.test(lower)) violations.push("analysis_reference");

    const FORBIDDEN = [
        "structural brief",
        "shape: settled",
        "shape: contested",
        "shape: keystone",
        "shape: linear",
        "shape: tradeoff",
        "shape: dimensional",
        "shape: exploratory",
        "shape: contextual",
        "leverage inversion",
        "articulation point",
        "high-support claim",
        "low-support claim",
    ];

    FORBIDDEN.forEach(phrase => {
        if (lower.includes(phrase)) {
            violations.push(`phrase: ${phrase}`);
        }
    });

    return {
        leaked: violations.length > 0,
        violations
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// META QUERIES
/**
 * Detects whether a user message is a meta-query about the assistant itself (models, sources, structure, provenance, or reasoning).
 *
 * @param message - The user's input message to classify
 * @returns `true` if the message asks about models, sources, structure/map/graph, provenance, or the assistant's reasoning, `false` otherwise
 */

export function isMetaQuery(message: string): boolean {
    return [
        /how many (models|experts|sources|perspectives)/i,
        /what (models|sources)/i,
        /show (me )?(the )?(structure|map|graph)/i,
        /how (do|does) (you|this) work/i,
        /where (does|did) this come from/i,
        /explain your(self| reasoning)/i,
    ].some(p => p.test(message));
}

/**
 * Produce a concise, user-facing meta-summary of a structural analysis.
 *
 * The returned text lists the detected topology pattern and confidence, count of strongly supported positions,
 * count of tensions (conflicts and tradeoffs), gap count from ghost analysis, and the analysis' recommended action,
 * followed by a short prompt asking whether to continue or show the full breakdown.
 *
 * @param analysis - The structural analysis object from which to derive the summary
 * @returns A brief multi-line summary string suitable for presenting a high-level meta-response to the user
 */
export function buildMetaResponse(analysis: StructuralAnalysis): string {
    const { landscape, patterns, shape, ghostAnalysis } = analysis;
    const highSupportCount = analysis.claimsWithLeverage.filter(c => c.isHighSupport).length;
    const tensionCount = patterns.conflicts.length + patterns.tradeoffs.length;

    return `I drew from ${landscape.modelCount} expert perspectives to form this view.

• **Pattern**: ${shape.primaryPattern} (${Math.round(shape.confidence * 100)}% confidence)
• **Strong positions**: ${highSupportCount}
• **Tensions**: ${tensionCount}
• **Gaps**: ${ghostAnalysis.count}

${shape.implications.action}

Want the full breakdown, or shall we continue?`;
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN HANDLER
/**
 * Orchestrates a single user turn: selects a stance, builds a concierge prompt, calls the LLM, parses and post-processes the result, and returns the final response and metadata.
 *
 * @param userMessage - The user's input message to respond to.
 * @param analysis - Structural analysis of the problem (provides topology, claims, tensions, and related context used to build the prompt).
 * @param callLLM - Function that accepts a prompt string and returns the raw LLM output.
 * @param options - Optional runtime controls:
 *   - stanceOverride: force a specific concierge stance instead of automatic selection.
 *   - conversationHistory: prior conversation content to include in the prompt.
 *   - activeWorkflow: a multi-step workflow state to include in the prompt.
 *   - isFirstTurn: whether this is the first turn for framing purposes.
 * @returns An object with:
 *   - response: the processed user-facing response string,
 *   - stance: the chosen concierge stance,
 *   - stanceReason: the reason for the stance selection (e.g., 'query_signal', 'shape_default', or 'user_override'),
 *   - signal: any parsed ConciergeSignal produced by the LLM (or `null` if none).
 *
 * Side effects:
 * - May log warnings if machinery leakage is detected or if a parsed batch prompt fails validation.
 */

export async function handleTurn(
    userMessage: string,
    analysis: StructuralAnalysis,
    callLLM: (prompt: string) => Promise<string>,
    options?: {
        stanceOverride?: ConciergeStance;
        conversationHistory?: string;
        activeWorkflow?: ActiveWorkflow;
        isFirstTurn?: boolean;
    }
): Promise<HandleTurnResult> {

    // Handle meta queries
    if (isMetaQuery(userMessage)) {
        return {
            response: buildMetaResponse(analysis),
            stance: 'default',
            stanceReason: 'meta_query',
            signal: null
        };
    }

    // Select stance
    const selection = options?.stanceOverride
        ? { stance: options.stanceOverride, reason: 'user_override' as const, confidence: 1.0 }
        : selectStance(userMessage, analysis.shape);

    // Build and execute prompt
    const prompt = buildConciergePrompt(userMessage, analysis, {
        stance: selection.stance,
        conversationHistory: options?.conversationHistory,
        activeWorkflow: options?.activeWorkflow,
        isFirstTurn: options?.isFirstTurn,
    });
    const raw = await callLLM(prompt);

    // Parse output for signals
    const parsed = parseConciergeOutput(raw);

    // Post-process user-facing response
    const processed = postProcess(parsed.userResponse);

    // Check for leakage
    const leakage = detectMachineryLeakage(processed);
    if (leakage.leaked) {
        console.warn('[ConciergeService] Machinery leakage detected:', leakage.violations);
    }

    // Log signal and validate batch prompt if present
    if (parsed.signal) {
        console.log('[ConciergeService] Signal detected:', parsed.signal.type);
        const validation = validateBatchPrompt(parsed.signal.batchPrompt);
        if (!validation.valid) {
            console.warn('[ConciergeService] Batch prompt quality issues:', validation.issues);
        }
    }

    return {
        response: processed,
        stance: selection.stance,
        stanceReason: selection.reason,
        signal: parsed.signal
    };
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════

export const ConciergeService = {
    selectStance,
    buildConciergePrompt,
    buildStructuralBrief,
    postProcess,
    detectMachineryLeakage,
    isMetaQuery,
    buildMetaResponse,
    handleTurn,
    // Re-export signal parsing for convenience
    parseConciergeOutput,
    validateBatchPrompt,
};