/** The section named in the address, or the first one ("") when it is missing or unknown. */
export const pickTab = (value: string | string[] | undefined, known: string[]) => (typeof value === "string" && known.includes(value) ? value : "");
