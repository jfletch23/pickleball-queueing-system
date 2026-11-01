import { WebSocketServer } from "ws"
import { getDashboardState, getPartiesState, getPractice } from "./helpers.js"

//This is a map with the practiceCode being the key and the value being a set of websockets
const rooms = new Map()

//Sends a message to every websocket associated with the practiceCode
export function broadcast(code, payload) {
  //Websockets can only transmit strings not JavaScript objects, so need to stringify the payload object
  const msg = JSON.stringify(payload)
  //Get the set of websockets associated with the practice code and for each item in the set, check that if its readyState is 1 (meaning websocket is open and able to receive a message) then send the message
  //Note usage of ? because it is possible to broadcast to a practice code that doesn't have any web sockets associated with it (no entry in the map), in that case nothing will happen
  rooms.get(code)?.forEach((s) => s.readyState === 1 && s.send(msg))
}

//Removes a websocket from the set associated with a practiceCode
function leaveRoom(socket) {
  //Get my set of websockets
  const room = rooms.get(socket.practiceCode)
  //If no value exists for that key in the map, return since cannot leave a room that does not exist
  if (!room) return
  //If there is a set, delete the given socket from that set of sockets
  room.delete(socket)
  //If set is now empty after deleting that socket, then delete the key and value pair from the map
  if (room.size === 0) rooms.delete(socket.practiceCode)
}

function webSocketOnConnection(socket) {
  //This isAlive and Pong stuff relates to the setTimeout function found below where this function is passed
  //Need this first socket.isAlive = true to make sure newly created websockets are considered alive, can't just wait for a ping to be considered alive
  socket.isAlive = true
  socket.on("pong", () => (socket.isAlive = true))
  console.log("ws connection established")
  
  //Event listener for when socket receives a message
  socket.on("message", async (raw) => {
    let msg
    //Try block since I have JSON parsing logic and I am calling DB helper functions
    try {
      //Try to parse the raw string message into a JSON object
      msg = JSON.parse(raw.toString())
      //Call helper function to query the practice from the DB based on the practice code, if it doesn't not exist will return undefined
      const practice = await getPractice(msg.code)
      if (!practice) {
        //Send response message saying practice not found
        socket.send(
          JSON.stringify({type: "error", error: "Practice not found"})
        )
        return
      }
      //Cleans up in case user has switched rooms, need to leave the old one first before joining the new one
      //If this is the first time a user is joining a room, socket.practiceCode will be undefined and in leaveRoom it will return without doing anything
      leaveRoom(socket)
      //After leaving a previous room the user was in, now can set their practiceCode attribute to the new practice code of the current room they are in 
      socket.practiceCode = msg.code
      //If the rooms map does not have a key value pair for the current practiceCode, create a new key value pair with an empty set as the value
      if (!rooms.has(msg.code)) {
        rooms.set(msg.code, new Set())
      }
      //Get the set of websockets associated with the practiceCode and add this new socket to that set (it could be an empty set, see line above)
      rooms.get(msg.code).add(socket);

      if (msg.action === "fetch_initial_state" && typeof msg.code === "string") {
        const state = await getDashboardState(practice, msg.code)
        //Send message with a type instead of an action since it is going from server to client
        //Need to send 2 messages since 2 different handlers get called for dashboard state and parties state
        //TODO: make it just 1 message dashboard_state message which handles party state too, just saving this change for its own commit
        socket.send(JSON.stringify({type: "dashboard_state", state}))
        const partyState = await getPartiesState(practice, msg.code)
        socket.send(JSON.stringify({type: "party_state", partyState}))
      }
      
    //Catch any errors and send a response message back to client
    } catch (error) {
      console.error("Websocket error", error)
      //Check if it's specifically a JSON parsing failure vs a DB failure
      const errorMessage = error instanceof SyntaxError ? "Invalid JSON format" : "Server error processing your request";
      socket.send(JSON.stringify({ type: "error", error: errorMessage }))
      return
    }

  })
  //When the socket closes, call leaveRoom on the socket to remove it from the rooms map
  socket.on("close", () => leaveRoom(socket));
}

export function setupWebSocket(server) {
  //Create a new websocket attached to the same port as the Express app HTTP server passed in from server.js
  //Need the path so it doesn't try to intercept all HTTP requests, only handles requests ending in /ws, that is like the endpoint
  const wss = new WebSocketServer({ server, path: "/ws" });
  //Register event listener for whenever a websocket connection is created
  //Look in useQueueSocket.ts hook for client code to connect to websocket (see ws.onopen, it fires at the same time as wss.on("connection"))
  wss.on("connection", webSocketOnConnection)

  //Sends a ping every 30 seconds to not only determine if socket is dead, but also keeps socket from being forcibly closed by other network infrastructure
  setInterval(() => {
    //Wss.clients is a Set containing all clients across different potential practice codes, so this is as opposed to using the map to get all sockets associated with a practice code
    wss.clients.forEach((s) => {
      //If this custom attribute on the socket is still false 30 seconds after the ping, close the connection
      if (!s.isAlive) {
        return s.terminate();
      }
      //If the socket is alive, set isAlive to false and ping the socket
      //See socket.on("pong") in webSocketOnConnection function which executes every time a ping is sent and sets isAlive to true
      s.isAlive = false
      s.ping()
    })
  }, 30000)
}