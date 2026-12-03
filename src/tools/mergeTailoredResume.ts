import * as z from "zod";
import { ResumeSchema, TailorOutputSchema, TailoredResumeSchema } from "../agent/state";

type Resume = z.infer<typeof ResumeSchema>;
type TailorOutput = z.infer<typeof TailorOutputSchema>;
type TailoredResume = z.infer<typeof TailoredResumeSchema>;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const extractNumbers = (text: string): string[] =>
    (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, ""));

/**
 * Builds the final tailored resume from the LLM's output and the parsed original.
 *
 * Guarantees, enforced in code and not by prompting:
 *  - title, company, duration and education always equal the original, in the original order
 *  - every original job appears; if the model gave nothing usable, its original bullets are kept
 *  - skills never include something the original resume doesn't mention
 *  - bullets never contain a number (metric) that isn't in the original resume
 *
 * Free text (summary, reworded bullets) cannot be fully verified deterministically.
 * Returns warnings describing every correction, for logging.
 */
export const mergeTailoredResume = (
    original: Resume,
    llm: TailorOutput,
    originalResumeText: string
): { tailored: TailoredResume; warnings: string[] } => {
    const warnings: string[] = [];
    const sourceText = `${originalResumeText}\n${JSON.stringify(original)}`;
    const knownNumbers = new Set(extractNumbers(sourceText));

    // --- Experience: identity fields from the original, bullets from the model ---
    const bulletsByIndex = new Map<number, string[]>();
    for (const entry of llm.experience) {
        if (entry.index < 0 || entry.index >= original.experience.length) {
            warnings.push(`Ignored tailored experience with out-of-range index ${entry.index}`);
        } else if (bulletsByIndex.has(entry.index)) {
            warnings.push(`Ignored duplicate tailored experience for index ${entry.index}`);
        } else {
            bulletsByIndex.set(entry.index, entry.bullets);
        }
    }

    const experience = original.experience.map((job, index) => {
        const proposed = bulletsByIndex.get(index);
        if (!proposed) {
            warnings.push(`No tailored bullets for "${job.title}" at ${job.company}; kept original bullets`);
            return { ...job, bullets: [...job.bullets] };
        }

        const bullets = proposed.map((b) => b.trim()).filter(Boolean).filter((bullet) => {
            const invented = extractNumbers(bullet).filter((n) => !knownNumbers.has(n));
            if (invented.length > 0) {
                warnings.push(`Dropped bullet with figures not in the original (${invented.join(", ")}): "${bullet}"`);
                return false;
            }
            return true;
        });

        if (bullets.length === 0) {
            warnings.push(`No usable tailored bullets for "${job.title}" at ${job.company}; kept original bullets`);
            return { ...job, bullets: [...job.bullets] };
        }
        return { title: job.title, company: job.company, duration: job.duration, bullets };
    });

    // --- Skills: model's order, limited to skills the original resume actually mentions ---
    const originalSkills = new Set(original.skills.map(normalize));
    const isGrounded = (skill: string): boolean => {
        if (originalSkills.has(normalize(skill))) return true;
        const pattern = new RegExp(`(?<![\\w])${escapeRegExp(skill.trim())}(?![\\w])`, "i");
        return pattern.test(sourceText);
    };

    const skills: string[] = [];
    const seen = new Set<string>();
    for (const skill of llm.skills) {
        const key = normalize(skill);
        if (!key || seen.has(key)) continue;
        if (!isGrounded(skill)) {
            warnings.push(`Dropped skill not found in the original resume: "${skill}"`);
            continue;
        }
        seen.add(key);
        skills.push(skill.trim());
    }
    // Never lose an original skill: anything the model left out goes at the end
    for (const skill of original.skills) {
        const key = normalize(skill);
        if (key && !seen.has(key)) {
            seen.add(key);
            skills.push(skill.trim());
        }
    }

    return {
        tailored: {
            summary: llm.summary.trim(),
            experience,
            skills,
            education: original.education.map((e) => ({ ...e })),
        },
        warnings,
    };
};
