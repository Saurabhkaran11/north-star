import { z } from "zod";

export const evaluationSchema = z
  .object({
    address: z.string().trim().regex(/^agent1[a-z0-9]{50,70}$/, "An agent address starts with agent1 and is about 65 characters long."),
    // Each field is one line of the message, so a line break would start a new field.
    claim: z.string().trim().min(1, "Say what the listing claims.").max(400, "Keep the claim under 400 characters.").regex(/^[^\r\n]*$/, "Keep the claim on one line."),
    prompt: z.string().trim().max(3000, "Keep the test message under 3,000 characters."),
    runs: z.number().int().min(1).max(5),
    cases: z.number().int().min(1).max(3),
    auto: z.boolean(),
  })
  .refine((v) => v.auto || v.prompt.length > 0, { path: ["prompt"], message: "Write a test message, or let the Inspector write it." });
export type EvaluationInput = z.infer<typeof evaluationSchema>;

export const listingSchema = z.object({
  listing: z.string().trim().min(1, "Paste the listing you plan to publish.").max(5000, "Keep the listing under 5,000 characters."),
});
export type ListingInput = z.infer<typeof listingSchema>;

export const jobSchema = z.object({
  need: z.string().trim().min(1, "Say what you need.").max(3000, "Keep the request under 3,000 characters."),
  budget: z.number({ error: "Enter a whole number of credits." }).int("Enter a whole number of credits.").min(1, "The budget must be at least 1 credit.").max(10000, "The budget can be at most 10,000 credits."),
  review: z.boolean(),
});
export type JobInput = z.infer<typeof jobSchema>;

/** The plain messages the agents understand (northstar/inspector.py, northstar/broker.py). */
export const evaluationMessage = (v: EvaluationInput) =>
  `${v.address}\nclaim: ${v.claim}\nruns: ${v.runs}\n${v.auto ? `cases: ${v.cases}` : `prompt: ${v.prompt}`}`;
export const jobMessage = (v: JobInput) => `${v.need} Budget: ${v.budget} credits.${v.review ? " Ask me first." : ""}`;
