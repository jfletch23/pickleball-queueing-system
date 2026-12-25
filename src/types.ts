import { z } from "zod";

//Can't import MongoDB into typescript because it can't be loaded by the browser, so just using Regex to verify I have a valid ObjectId
export function isValidObjectId(id: string): boolean {
	return /^[0-9a-fA-F]{24}$/.test(id);
}

const MongoDBIDSchema = z
	.string()
	.refine((val) => isValidObjectId(val), { message: "Invalid objectId" });

//Converts ISO string into Date type allowing access to Date methods
const DateSchema = z.string().transform((val) => new Date(val));

const UserSchema = z.object({
	id: MongoDBIDSchema,
	username: z.string(),
});

//Enum taken from helpers.js
const ChipStatusSchema = z.enum(["waiting", "playing", "completed"]);

//The base chip schema without the courtNumber or playingStartTime or a specific status
const BaseChipSchema = z.object({
	_id: MongoDBIDSchema,
	practiceCode: z.string().length(6),
	players: z.array(UserSchema),
	status: ChipStatusSchema,
	createdAt: DateSchema,
});

//QueueChip with the specific status of waiting and a null value for courtNumber and playingStartTime
const QueueChipSchema = BaseChipSchema.extend({
	status: z.literal("waiting"),
	courtNumber: z.null(),
	playingStartTime: z.null(),
});

//Court Schema with the specific status of playing and a positive number for courtNumber and playingStartTime (playingStartTime is a Unix timestamp as opposed to an ISO string)
const CourtSchema = BaseChipSchema.extend({
	status: z.literal("playing"),
	courtNumber: z.number().positive(),
	playingStartTime: z.number().positive(),
});

export const DashboardStateSchema = z.object({
	queue: z.array(QueueChipSchema),
	courts: z.array(CourtSchema),
	admins: z.array(MongoDBIDSchema),
});

//Now moving on to party related schemas, starting with the party request
const PartyRequestSchema = z.object({
	id: MongoDBIDSchema,
	username: z.string(),
	requestedAt: DateSchema,
});

const PartySchema = z.object({
	_id: MongoDBIDSchema,
	players: z.array(UserSchema),
	createdAt: DateSchema,
	leaderId: MongoDBIDSchema,
	requests: z.array(PartyRequestSchema),
});

export const PartyStateSchema = z.object({
	parties: z.array(PartySchema),
});

//Special schema for the enqueue party endpoint which responds with both dashboard state and party state info
export const DashboardWithPartiesSchema = z.object({
	state: DashboardStateSchema,
	partyState: PartyStateSchema,
});

//Exporting my types to be used by rest of the frontend
export type User = z.infer<typeof UserSchema>;
export type QueueChip = z.infer<typeof QueueChipSchema>;
export type Court = z.infer<typeof CourtSchema>;
export type Party = z.infer<typeof PartySchema>;
export type DashboardState = z.infer<typeof DashboardStateSchema>;
export type PartyState = z.infer<typeof PartyStateSchema>;
export type PartyJoinRequest = z.infer<typeof PartyRequestSchema>;
export type DashboardWithPartiesState = z.infer<
	typeof DashboardWithPartiesSchema
>;

//Not necessary to use Zod for this type, just need it in multiple files so putting it in this types file
export type ErrorModalState = {
	title?: string;
	message: string;
	resolve?: () => void;
} | null;

//Not using Zod for theme stuff because it does not come from server is just overkill
//The different types of themes along with info about them such as a description and an array of swatches
export type ThemeName = "forest" | "dark" | "ocean" | "sunset";

type ThemeInfo = {
	name: string;
	description: string;
	swatches: string[];
};

export const THEMES: Record<ThemeName, ThemeInfo> = {
	forest: {
		name: "Forest",
		description: "Green, like the court",
		swatches: ["#15803d", "#16a34a", "#84cc16", "#f9fafb"],
	},
	dark: {
		name: "Dark",
		description: "For practices that run late",
		swatches: ["#111827", "#1f2937", "#22c55e", "#374151"],
	},
	ocean: {
		name: "Ocean",
		description: "Blue, kinda chill",
		swatches: ["#1e3a8a", "#2563eb", "#7dd3fc", "#eff6ff"],
	},
	sunset: {
		name: "Sunset",
		description: "Orange and warm",
		swatches: ["#9a3412", "#ea580c", "#fb923c", "#fff7ed"],
	},
};
