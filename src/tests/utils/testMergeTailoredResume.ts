import { mergeTailoredResume } from "../../tools/mergeTailoredResume";

// Pure-function test: no LLM, network or database required.
const original = {
    contact: { name: "Jane Doe", email: "jane@example.com", phone: "555-0100", location: "Austin, TX" },
    experience: [
        {
            title: "Senior Engineer", company: "Acme Corp", duration: "2020 - Present",
            bullets: ["Led a team of 5 engineers building microservices", "Cut deploy time by 60% with CI/CD"],
        },
        {
            title: "Engineer", company: "Globex", duration: "2017 - 2020",
            bullets: ["Built REST APIs in Python serving 10,000 users"],
        },
    ],
    education: [{ degree: "BS Computer Science", institution: "State University", year: "2017" }],
    skills: ["Python", "Docker", "Go"],
};
const rawText = "Jane Doe ... Led a team of 5 engineers ... 60% ... 10,000 users ... Python Docker Go Kubernetes ... Google Cloud";

let failures = 0;
const check = (condition: boolean, name: string) => {
    console.log(`${condition ? "✓" : "✗"} ${name}`);
    if (!condition) failures++;
};

// 1. Identity fields come from the original, even when the model returns extra/odd data
{
    const { tailored } = mergeTailoredResume(original, {
        summary: "  Engineer with microservices experience.  ",
        skills: ["Python", "Docker"],
        experience: [
            { index: 1, bullets: ["Developed Python REST APIs for 10,000 users"] },
            { index: 0, bullets: ["Led 5 engineers building microservices", "Reduced deploy time by 60% using CI/CD"] },
        ],
    }, rawText);
    check(tailored.experience.map((e) => e.title).join() === "Senior Engineer,Engineer", "job order and titles come from the original");
    check(tailored.experience[0].company === "Acme Corp" && tailored.experience[0].duration === "2020 - Present", "company and duration preserved");
    check(tailored.experience[0].bullets[0] === "Led 5 engineers building microservices", "model bullets matched to the right job by index");
    check(JSON.stringify(tailored.education) === JSON.stringify(original.education), "education equals the original");
    check(tailored.summary === "Engineer with microservices experience.", "summary is trimmed");
}

// 2. Out-of-range / duplicate indexes are ignored, missing jobs keep their original bullets
{
    const { tailored, warnings } = mergeTailoredResume(original, {
        summary: "s", skills: [],
        experience: [
            { index: 7, bullets: ["ghost job"] },
            { index: 0, bullets: ["Led 5 engineers"] },
            { index: 0, bullets: ["duplicate"] },
        ],
    }, rawText);
    check(tailored.experience.length === 2, "every original job appears exactly once");
    check(tailored.experience[0].bullets.join() === "Led 5 engineers", "first entry for an index wins");
    check(tailored.experience[1].bullets.join() === original.experience[1].bullets.join(), "job with no tailored bullets keeps original bullets");
    check(warnings.length >= 3, "each correction is reported");
}

// 3. Invented figures are dropped; if nothing usable remains the original bullets are kept
{
    const { tailored, warnings } = mergeTailoredResume(original, {
        summary: "s", skills: [],
        experience: [
            { index: 0, bullets: ["Led 5 engineers", "Increased revenue by 300%"] },
            { index: 1, bullets: ["Served 2 million users"] },
        ],
    }, rawText);
    check(tailored.experience[0].bullets.join() === "Led 5 engineers", "bullet with an invented metric is dropped");
    check(tailored.experience[1].bullets.join() === original.experience[1].bullets.join(), "all-invalid bullets fall back to the originals");
    check(warnings.some((w) => w.includes("300")), "dropped figure is named in the warning");
}

// 4. Skills: ungrounded ones removed, word boundaries respected, originals never lost
{
    const { tailored } = mergeTailoredResume(original, {
        summary: "s",
        skills: ["Docker", "Rust", "Kubernetes", "Go", "docker", "Google Cloud"],
        experience: [],
    }, rawText);
    check(!tailored.skills.includes("Rust"), "skill absent from the resume is dropped");
    check(tailored.skills.includes("Kubernetes") && tailored.skills.includes("Google Cloud"), "skill mentioned in the resume text is kept");
    check(tailored.skills.filter((s) => s.toLowerCase() === "docker").length === 1, "duplicate skills are removed");
    check(tailored.skills[0] === "Docker", "model ordering is respected");
    check(["Python", "Docker", "Go"].every((s) => tailored.skills.includes(s)), "original skills are never lost");

    const { tailored: t2 } = mergeTailoredResume({ ...original, skills: ["Python"] }, {
        summary: "s", skills: ["Go"], experience: [],
    }, "I worked at Google on Python");
    check(!t2.skills.includes("Go"), '"Go" is not matched inside "Google"');
}

if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
}
console.log("\n✅ All merge checks passed");
