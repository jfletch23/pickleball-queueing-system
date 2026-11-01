import { db } from "./db.js";
import { ObjectId } from "mongodb";

//-----------------TOP LEVEL CONSTANTS---------------------------------------
//Basically defining an ENUM in Javascript
export const QUEUE_STATUS = Object.freeze({
  WAITING: "waiting",
  PLAYING: "playing",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

export const MAX_QUEUE_CHIP_SIZE = 4;
export const MAX_PARTY_SIZE = 4;

export const practices = db.collection("practices");
export const queueChips = db.collection("queue_chips");
export const parties = db.collection("parties");

//----------------HELPER FUNCTIONS---------------------------------
//Many of my helper functions do database operations but they don't need a try catch block because the error will bubble up to my middleware function which will have a try catch block and is able to send a response with the error status code which I cannot do from the helper function

//Generates a random number between 0 and 1 and then converts that to a string using base 36 (the highest possible base),
//Then takes the 3rd through 9th characters of that string, meaning it excludes the the zero and the decimal point and makes it all uppercase
//Note base 36 is 0-9 plus a-z
export function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

//Checks that the MongoDB object ID is valid by first checking it is a string and then using ObjectId.isValid method built into MongoDB ObjectID package
export function isValidId(id) {
  return typeof id === "string" && ObjectId.isValid(id);
}

export async function getPractice(practiceCode) {
  return await practices.findOne({code: practiceCode})
}

//Honestly not sure this function is necessary for the end product, I believe it is mainly used to fill empty courts at the start of a practice
//Only leaving it in for now because I commented it
export async function fillEmptyCourts(code, numCourts) {
	//Gets all queue chips relevant to the current practice that on courts and only outputs the court number (the projection is like a SELECT with 1 meaning true) 
	//Also since this is a find you need toArray() since you might get multiple objects
  const playing = await queueChips
    .find(
      { practiceCode: code, status: QUEUE_STATUS.PLAYING },
      { projection: { courtNumber: 1 } }
    )
    .toArray();
	//Create a new set (meaning no duplicates) of just the court numbers, this is all of the courts that currently have games
  const taken = new Set(playing.map((c) => c.courtNumber));

  //Start at 1 since courts are not 0 indexed, courts start at 1 and go to numCourts (2,3,4 etc...)
  for (let n = 1; n <= numCourts; n++) {
    //If court is full, skip this iteration of the for loop
    if (taken.has(n)) continue;
    //If court is not full, populate it with a waiting queue chip
    const chip = await queueChips.findOneAndUpdate(
      {
        //QueueChip is relevant to this practice, has a waiting status, and has exactly 4 players
        practiceCode: code,
        status: QUEUE_STATUS.WAITING,
        $expr: { $eq: [{ $size: "$players" }, 4] },
      },
      {
        $set: {
          status: QUEUE_STATUS.PLAYING,
          courtNumber: n,
          playingStartTime: Date.now(),
        },
      },
      { sort: { createdAt: 1 } },
    );
    //If the find one and update fails, break out of the for loop
    if (!chip) break;
  }
}

//Critical helper function which gets the dashboard state (queue chips, courts, list of admins)
//Takes in two parameters: the practice object and the string practiceCode
export async function getDashboardState(practice, practiceCode) {
  //Gets an array of all queueChips that are waiting or playing for this relevant practice, sorted oldest to be first in the array
  const chips = await queueChips
    .find({
      practiceCode: practiceCode,
      status: { $in: [QUEUE_STATUS.WAITING, QUEUE_STATUS.PLAYING] },
    })
    .sort({ createdAt: 1 })
    .toArray();
  //Maps player UUID to their player object found in the practice object (includes id, username, password)
  const playerMap = new Map(
    practice.players.map((player) => [player.id.toString(), player]),
  );

  //Maps each chip to a new object including all of the keys from the previous object with a new players key
  //The players key takes each playerId found in the original chips players key and gets the player object from the map defined above
  //If player ID does not exist in the map defined above, it just returns an object with the ID and a username of "Unknown player"
  //Uses destructuring to separate password key from otherData and returns the otherData object as the value for the players key
  //In this case otherData just consists of id and username
  //So now have queue chips with player username and player ID by combining my practice object with my queue chips collection
  const hydratedChips = chips.map((chip) => ({
    ...chip,
    players: chip.players.map((playerId) => {
      const foundPlayer = playerMap.get(playerId.toString());
      if (!foundPlayer) {
        return { id: playerId, username: "Unknown player" };
      }
      const {password, ...otherData} = foundPlayer;
      return otherData
    })
  }))
  
  //Separate hydrated queue chips into ones in the queue (status of waiting) and those on the court (status of playing)
  //Make sure to sort the courts by the courtNumber so my state object that gets returned is in the correct order and everything gets displayed on the client correctly
  const queue = hydratedChips.filter((item) => item.status === QUEUE_STATUS.WAITING)
  const courts = hydratedChips.filter((item) => item.status === QUEUE_STATUS.PLAYING)
  //a.courtNumber - b.courtNumber sorts in ascending order
  const sorted_courts = courts.sort((a, b) => a.courtNumber - b.courtNumber)
  return {queue: queue, courts: sorted_courts, admins: practice.admins}
}

//Helper function, not middleware
//TODO: comment this function
export async function getPartiesState(practice, practiceCode) {
  const partyArray = await parties.find({practiceCode: practiceCode}).sort({createdAt: 1}).toArray()
  const playerMap = new Map(
    practice.players.map((player) => [player.id.toString(), player]),
  );

  const hydratedParty = partyArray.map((party) => ({
    ...party,
    players: party.players.map((playerId) => {
      const foundPlayer = playerMap.get(playerId.toString());
      if (!foundPlayer) {
        return { id: playerId, username: "Unknown player" };
      }
      const {password, ...otherData} = foundPlayer;
      return otherData
    }),
    requests: party.requests.map((request) => {
      const foundPlayer = playerMap.get(request.playerId.toString());
      if (!foundPlayer) {
        return {playerId: request.playerId, username: "Unknown player", requestedAt: request.requestedAt}
      }
      const {password, ...otherData} = foundPlayer
      return {...otherData, requestedAt: request.requestedAt}
    })
  }))

  return {parties: hydratedParty}
}