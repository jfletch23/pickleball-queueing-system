import { MongoClient } from "mongodb";

//Create MongoDB client
const client = new MongoClient(process.env.MONGODB_URI);

//Connect to database
export async function connectDB() {
	try {
		//Connect to MongoDB client
		await client.connect();
		console.log("Connected to MongoDB");
		//Ping database to verify connection
		const ping = await client.db("PickleballDB").command({ ping: 1 });
		if (ping.ok !== 1) {
			throw new Error("MongoDB Ping Failed");
		}
		console.log("✅ Verified connection to MongoDB Client");
		const db = client.db("PickleballDB");
		//Index information persists so I don't need to call it everytime I connect to the DB but it is idempotent so it doesn't do anything to call it again
		//It is good documentation to leave it for now
		//Makes it so practice code is basically a primary key sorted by ascending order
		await db.collection("practices").createIndex({ code: 1 }, { unique: true });
		//A player can only be in one party per practice (also blocks double-click duplicates)
		await db
			.collection("parties")
			.createIndex({ practiceCode: 1, players: 1 }, { unique: true });
		console.log("✅ Database indexes created");
	} catch (error) {
		console.error("❌ Fatal Error during database initialization: ", error);
		process.exit(1);
	}
}

//A unified shutdown function for both local development and Render
export async function shutdownDB() {
	await client.close();
	console.log("🛑 MongoDB connection pool closed cleanly.");
}

export const db = client.db("PickleballDB");
