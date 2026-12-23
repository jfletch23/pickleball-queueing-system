//Imports, note use of import instead of require syntax since this is a javascript module as required by it being a React vite project

import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookie from "cookie-session";
import express from "express";
import { connectDB, shutdownDB } from "./db.js";
import * as routes from "./routes.js";
import { setupWebSocket } from "./websocket.js";

//Create Express App
const app = express();
//Use JSON middleware which populates req.body object with parsed JSON object
app.use(express.json());

//Cookie middleware for session cookie
//Used for authentication information like if the user is logged in, what their uuid is, what their username is
//Note, theme information is stored in localStorage not a server side cookie like this
app.use(
	cookie({
		name: "session",
		keys: [
			process.env.COOKIE_SECRET_KEY_ONE,
			process.env.COOKIE_SECRET_KEY_TWO,
		],
		maxAge: 4 * 60 * 60 * 1000, //4 hours in milliseconds
	}),
);

//------------SERVING STATIC FILES---------
//Notably needs to be above auhentication middleware so I can actually load the website to log into the website
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, "..", "dist");
app.use(express.static(distPath));

//-----------AUTHENTICATION ENDPOINTS-----------------------
app.post("/api/create/practice", routes.createPractice);

//checkPracticeExists is a custom middleware to check given practice code exists in the database,
//Need to define it in the .get or .post because that way it can get the URL parameter for the practice code (as opposed to doing app.use)
app.post(
	"/api/practice/:code/join",
	routes.checkPracticeExists,
	routes.joinPractice,
);

app.get("/api/auth/status", routes.getAuthStatus);

app.post("/api/logout", routes.authentication_middleware, routes.logout);

//-----------PRACTICE ENDPOINTS-----------------------
app.get(
	"/api/practice/:code",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.getPracticeEndpoint,
);
app.post(
	"/api/practice/:code/delete",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.deletePractice,
);

app.post(
	"/api/practice/:code/player/enqueue",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.enqueuePlayer,
);
app.patch(
	"/api/practice/:code/queue/:queueChipId/enqueue",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.specificEnqueuePlayer,
);
app.get(
	"/api/practice/:code/state",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.getState,
);
app.post(
	"/api/practice/:code/game/end",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.endGame,
);

app.post(
	"/api/practice/:code/player/appointadmin",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.appointAdmin,
);
app.post(
	"/api/practice/:code/queue/leave",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.leaveQueue,
);

//---PARTY ENDPOINTS-----
app.get(
	"/api/practice/:code/parties",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.getParties,
);

app.post(
	"/api/practice/:code/party/create",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.createParty,
);

app.post(
	"/api/practice/:code/party/:partyId/request",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.requestJoinParty,
);
app.post(
	"/api/practice/:code/party/:partyId/request/cancel",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.cancelJoinRequest,
);
app.patch(
	"/api/practice/:code/party/:partyId/request/accept",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.acceptJoinRequest,
);
app.patch(
	"/api/practice/:code/party/:partyId/request/reject",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.rejectJoinRequest,
);
app.post(
	"/api/practice/:code/party/:partyId/leave",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.leaveParty,
);

app.post(
	"/api/practice/:code/party/:partyId/enqueue",
	routes.authentication_middleware,
	routes.checkPracticeExists,
	routes.checkPartyExists,
	routes.enqueueParty,
);

//----CATCH ALL ENDPOINT-----
//Code courtesy of Josue that protects against adding paths in URL causing errors
//Also have code on the front-end that renders a custom 404 not found page with a home page button (see App.tsx)
//Basically if my previous middleware does not catch the request it fallsback to this middleware which will always serve the index.html file
app.get("/{*path}", (_req, res) => {
	res.sendFile("index.html", { root: distPath });
});

//--------------WEBSOCKET---------------------
const server = http.createServer(app);
setupWebSocket(server);

//-----------START SERVER AND DATABASE CODE--------------
async function startServer() {
	await connectDB();
	const PORT = process.env.PORT || 3001;
	server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

startServer();

//--------------SHUTDOWN SERVER CODE---------------
async function gracefulShutdown(signal) {
	console.log(`\n⚠️ Received ${signal}. Starting graceful shutdown...`);
	try {
		server.close(async () => {
			console.log("HTTP server closed...");
			await shutdownDB();
			console.log("Graceful shutdown complete. Exiting process");
			process.exit(0);
		});

		//Safety fallback: If connections hang for more than 10 seconds, force exit
		setTimeout(() => {
			console.error(
				"⚠️ Could not close connections in time, forcefully shutting down",
			);
			process.exit(1);
		}, 10000);
	} catch (err) {
		console.error("Error during graceful shutdown: ", err);
		process.exit(1);
	}
}

//Wire up the signals in the entry point where they belong
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
