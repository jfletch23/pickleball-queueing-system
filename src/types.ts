//User type does not need anything else (password, or isAdmin). Just need to reference the id and the username
export interface User {
  id: string;
  username: string;
}

//Use players and _id attributes in QueuePage
//Can consider changing response from server to not include practiceCode, status, and createdAt
//Also note that the server response also includes a courtNumber (which can be null) and a playingStartTime (which can be null), see Court type below
export interface QueueChip {
  _id: string;
  practiceCode: string;
  players: User[];
  status: string;
  createdAt: Date;
}

//Use players, courtNumber, and _id attributes in QueuePage
//Use court.playingStartTime in Court component
//Extends QueueChip since a Court is a specific type of QueueChip with a status of "playing"
export interface Court extends QueueChip {
  courtNumber: number;
  playingStartTime: number; //Date.now() returns a number
}

//Use players, _id, leaderId, and requests attributes in QueuePage
//Can consider changing response from server to not include createdAt attribute since it is not used on client
export interface PartyLobby {
  _id: string;
  players: User[];
  createdAt: number;
  leaderId: string;
  requests: PartyJoinRequest[]
}

//Use id and username attributes in Party component
//Can consider changing response from server to not include requestedAt attribute
export interface PartyJoinRequest {
  id: string;
  username: string;
  requestedAt: Date;
}

//Dashboard state type used for all of the state information from the websocket to the dashboard
//All attributes from this type are used
export interface DashboardState {
  queue: QueueChip[];
  courts: Court[];
  admins: string[];
  parties: PartyLobby[];
}

//The different types of themes along with info about them such as a description and an array of swatches
export type ThemeName = "forest" | "dark" | "ocean" | "sunset";

export interface ThemeInfo {
  name: string;
  description: string;
  swatches: string[];
}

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
