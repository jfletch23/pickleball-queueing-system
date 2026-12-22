import { ObjectId } from "mongodb";
import { QUEUE_STATUS, MAX_PARTY_SIZE, MAX_QUEUE_CHIP_SIZE, practices, queueChips, parties, makeCode, isValidId, getPractice, getDashboardState, getPartiesState, findFirstMissing } from "./helpers.js";
import { broadcast } from "./websocket.js"

//---------------MIDDLEWARE-------------------------------
//Middleware for every request that requires authentication
//Verifies user is logged in, if they are go to next middleware, if they are not respond with a 401 status
export function authentication_middleware(req, res, next) {
  if (req.session.login === true) {
    next()
  } else {
    return res.status(401).json({error: "User is not authenticated"})
  }
}

//Middleware for every request that uses the practice code, it first checks the practice exists by doing a query of the database
//If the practice does exist, it attaches it to the request for usage in future middleware
//If the practice does not exist, it responds with a 404 status code
//If there is an error during the query, then respond with a 500 status code
export async function checkPracticeExists(req, res, next) {
  const { code } = req.params
  //Note an empty string would trigger this if block, like if the client for some reason calls the route with a double slash omitting the practice code in between the two slashes
  //Also technically if code was undefined or null it would trigger this if block but I don't think that would ever happen
  //If code is omitted completely without the extra slash then the endpoint would not be triggered and the server would respond with a 404 not found response
  if (!code || code.trim() === "") {
    return res.status(400).json({error : "Invalid practice code"})
  }
  try {
    const result = await getPractice(code)
    if (!result) {
      return res.status(404).json({ error: "Practice not found" });
    } else {
      req.practice = result;
      next();
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//Middleware for every request that uses the partyId
export async function checkPartyExists(req, res, next) {
  const { partyId } = req.params
  //First checks the party ID is a valid MongoDB ObjectID using an imported helper function
  //This imported helper function also verifies the type is a string, so if no partyId is in the payload then it would be undefined and type would not be a string and it would return false
  //Responds with 400 status code if the inputted party ID is not a valid MongoDB ObjectID
  if (!isValidId(partyId)) {
    return res.status(400).json({error: "Not a valid MongoDB ID for the party"})
  }
  //If it is a valid MongoDB ObjectId, do a query to check party exists
  try {
    const party = await parties.findOne({_id: new ObjectId(partyId), practiceCode: req.params.code})
    //If query returns undefined then party is not found
    if (!party) {
      return res.status(404).json({error: "Party not found"})
    }
    //If query did not return undefined, then attach the found party to the request and move on to the next middleware
    req.party = party
    next()
    //If the server has an issue doing the query, then respond with a 500 status code
  } catch(err) {
    return res.status(500).json({error : err.message})
  }
}

//---------------ENDPOINTS--------------------------------
//GET endpoint
//Route: /api/auth/status
//Purpose: get the authentication state of the user including their uuid, username, and the current practiceCode
export function getAuthStatus(req, res) {
  //Uses .session cookie defined in server.js
  //Force browsers and intermediate proxies to never cache auth checks
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  if (req.session.login === true) {
    return res.status(200).json({uuid : req.session.uuid, username: req.session.username, practiceCode: req.session.practiceCode})
  } else {
    return res.status(401).json({error: "Not authenticated"})
  }
}

//POST endpoint with empty payload, it is a POST request because it is changing the cookie so a GET request wouldn't make sense
//Route: /api/logout
//Purpose: to log user out by changing the cookie
export function logout(req, res) {
  //If user is currently logged in, set session cookie to null (deleting all attributes associated with it)
  //If the user is already logged out, do nothing
  //Either way respond with 200 status code that user is logged out
  if (req.session.login === true) {
    req.session = null
  }
  return res.status(200).json({success: "User logged out"})
}

//POST endpoint with username, password, and numCourts in payload
//Route: /api/create/practice
//Purpose: to create a new practice including generating its code and assigning its first player to it
export async function createPractice(req, res) {
  //If req.body is undefined (not a JSON payload for some reason) then set body to an empty JSON object
  const body = req.body || {}
  //If body is an empty JSON object the destructuring will still work just each constant will be undefined which will result in a 400 response
  const { username, password, numCourts } = body;
  //Basic data validation, check username and password exist, check numCourts is an integer greater than 0
  if (!username || !password || !Number.isInteger(numCourts) || numCourts < 1) {
    return res.status(400).json({error: "Username, password, and numCourts must be valid inputs"});
  }

  //Player object for database
  const player = {
    id: new ObjectId(),
    username: username.trim(),
    password: password.trim(),
  };

  //Practice object for database
  const practice = {
    players: [player],
    admins: [player.id],
    code: makeCode(),
    numCourts: numCourts,
  };
  try {
    //Insert into database
    await practices.insertOne(practice);
    //Set cookie attributes since user has now logged in by creating a practice
    req.session.login = true
    req.session.uuid = player.id
    req.session.username = player.username
    req.session.practiceCode = practice.code
    return res.status(201).json(practice);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(500).json({ error: "Practice code already exists, please try again"});
    } else {
      return res.status(500).json({ error: err.message });
    }
  }
};

//GET endpoint
//Route: /api/practice/:code
//Purpose: gets the practice object given its practice code
export function getPracticeEndpoint(req, res) {
  //Check practice exists middleware runs before this endpoint so I will have the practice attached to the request or have already responded with an error status code
  //Endpoint is just for testing and not used by client at this time
  //Some code to ensure response does not include user passwords
  const noPasswordPlayers = req.practice.players.map((player) => {
    const {password, ...otherData} = player
    return otherData
  })
  const noPasswordPractice = {...req.practice, players: noPasswordPlayers}
  return res.status(200).json(noPasswordPractice);
};

//POST endpoint with playerId in payload and practice code as URL parameter
//Route: /api/practice/:code/delete
//Purpose: deletes a practice including any connected queue chips or parties
export async function deletePractice(req, res) {
  const body = req.body || {}
  const { playerId } = body;
  //Helper function also would return false if playerId is undefined
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload"})
  }
  //Check practice.admins attribute which is an array of MongoDB IDs of the admins for that practice against playerId from POST payload to see if they are an admin
  if (!req.practice.admins.some((id) => id.toString() === playerId)) {
    return res.status(403).json({ error: "Given playerId is not an admin in the selected practice"});
  }
  try {
    //Have to delete the practice, any associated queue chips, and any associated parties all at once by doing Promise.all
    //Basically means will be awaiting on all of the promises in this array of promises and if one fails the whole thing fails and once they all suceed the whole thing suceeds
    const [practiceResult, chipsResult, partyResult] = await Promise.all([
      practices.deleteOne({code : req.params.code}),
      queueChips.deleteMany({practiceCode : req.params.code}),
      parties.deleteMany({practiceCode: req.params.code})
    ])
    //Some checks to make sure if everything wasn't deleted to respond with an error status code
    if (practiceResult.acknowledged != true || chipsResult.acknowledged != true || partyResult.acknowledged != true) {
      return res.status(500).json({error : "Error connecting to MongoDB"})
    }
    if (practiceResult.deletedCount === 0) {
      return res.status(500).json({ error: "Error practice not deleted" });
    }
    //Broadcast to websocket that practice has been deleted so all users on the socket can have their page updated
    broadcast(req.params.code, { type: "practice_deleted" });
    return res.status(200).json({ practiceResult: practiceResult, chipsResult: chipsResult, partyResult: partyResult });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//POST endpoint with username and password in payload and practice code as URL parameter
//Route: /api/practice/:code/join
//Purpose: logs into a practice either as an existing user or as a newly created user
export async function joinPractice(req, res) {
  const { code } = req.params;
  const body = req.body || {}
  let { username, password } = body
  //Data validation to ensure username and password are in POST request payload, don't need to worry about code because checkPracticeExists middleware handles that
  if (!username || !password || username.trim() === "" || password.trim() === "") {
    return res.status(400).json({ error: "Username and password are required" });
  }
  try {
    username = username.trim()
    password = password.trim()
    const practice = req.practice;
    //Searching for player to determine if this is a pre-existing user trying to log into the practice or trying to create a new account for the practice
    const player = practice.players.find((player) => player.username === username);
    //Player does not exist in practice object, need to create a new player and update the database
    if (!player) {
      //Create player object for database
      const player = {
        id: new ObjectId(),
        username: username,
        password: password,
      };
      //Update practice player's array with new database
      const result = await practices.findOneAndUpdate(
        { code: code },
        {
          $push: {
            players: player,
          },
        },
        { returnDocument: "after" },
      );
      //Result would be undefined due to a bad request of not finding the practice so could not find anything to update, I don't anticipate this happening due to checkPracticeExists middleware
      if (!result) {
        return res.status(400).json({error: "Could not find the practice associated with the given code"});
      //Successfully found and updated the practice with the newly created user who is now logged in
      } else {
        //Updating cookie now that the new user is logged in
        req.session.login = true
        req.session.uuid = player.id
        req.session.username = player.username
        req.session.practiceCode = code
        return res.status(201).json({ code : code, user : {id: player.id, username: player.username}});
      }
    } //end of if block saying player does not exist
    //player does exist
    else {
      if (player.password === password) {
        //Create user object for response
        const user = {id: player.id, username: player.username}
        //Update cookie now that user has logged in
        req.session.login = true
        req.session.uuid = user.id
        req.session.username = user.username
        req.session.practiceCode = code
        return res.status(200).json({success: "Successfully logged in", code: code, user: user});
      //Else block means player.password !== password
      } else {
        return res.status(400).json({ error: "Wrong password entered"});
      }
    }
    //Catch block for both getting the practice and updating the players array in the practice
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//POST endpoint with playerId in payload and practice code as URL parameter
//Route: /api/practice/:code/player/enqueue
//Purpose: Takes a player and puts them into a queue chip with status waiting
export async function enqueuePlayer(req, res) {
  const code = req.params.code;
  const body = req.body || {}
  const { playerId } = body;
  if (!isValidId(playerId)) {
    return res.status(400).json({ error: "Invalid playerId in POST request payload" });
  }
  try {
    const pid = new ObjectId(playerId)
    const alreadyInQueue = await queueChips.findOne({
      practiceCode: code, 
      status: {$in: [QUEUE_STATUS.WAITING, QUEUE_STATUS.PLAYING]}, 
      players: {$in: [pid]}
    })
    if (alreadyInQueue) {
      return res.status(409).json({error: "You're already in the queue or on a court"})
    }

    //Check that player is in the specified practice because if not I want to respond with a 400 status
    const playerInPractice = req.practice.players.some((player) => player.id.toString() === playerId)

    if (!playerInPractice) {
      return res.status(400).json({error: "Given playerId is not in specified practice"})
    }

    //Check that player who is trying to queue up is not already in a party, in that case there is a different way to queue up
    //I don't think the UI supports this happening, more of a just in case check on the server side
    const partyState = await getPartiesState(req.practice, code)
    //Flat map nested structure to be just an array of new ObjectId('xhjfhrgujrgf')
    const partyPlayersIds = partyState.parties.flatMap((party) => party.players.map((player) => player.id))
    //Note usage of .equals since comparing two objects instead of just comparing the string ObjectIds
    const alreadyInParty = partyPlayersIds.some((id) => id.equals(pid))
    if (alreadyInParty) {
      return res.status(409).json({error: "Given playerId is already in a party and thus cannot be enter into the queue this way"})
    }

    //One queueChip will have the following information upon creation
    //id
    //practiceCode it is associated with
    //players array of users
    //status (waiting or playing or completed)
    //createdAt (timestamp to rank queue chips)
    //courtNumber: null
    //playingStartTime: null
    //Two null values will get populated when queueChip becomes playing status

    //Gets queueChips associated with practiceCode and status of waiting
    //Then does an expression (like a query I think) to get documents with a playerIds array size of less than the max queue chip size
    //Then sort that output so oldest is first in the array
    //Then do a push to update that 1 gotten queueChip with the new playerId
    //The order is a little misleading, but it filters, uses options to narrow the filter to 1, and then updates that 1
    const updateChip = await queueChips.findOneAndUpdate(
      //FILTER object
      {
        practiceCode: code,
        status: QUEUE_STATUS.WAITING,
        $expr: { $lt: [{ $size: "$players" }, MAX_QUEUE_CHIP_SIZE] },
      },
      {
        $push: { players: pid },
      },
      //OPTIONS object
      {
        sort: { createdAt: 1 },
        //Rather than returning the found one it returns the updated one to updateChip constant
        returnDocument: "after",
      },
    );
    //Note updateChip will be null if it finds nothing from the filter, it won't try to update on null
    //If no open chips, create a new queueChip
    if (!updateChip) {
      const queueChip = {
        practiceCode: code,
        players: [pid],
        status: QUEUE_STATUS.WAITING,
        createdAt: new Date(),
        courtNumber: null,
        playingStartTime: null,
      };
      const result = await queueChips.insertOne(queueChip);
    }
    //If pre-existing queue chip was found and player pushed to it
    else {
      //Check queue chip is full meaning it is ready to be put onto a court
      if (updateChip.players.length === MAX_QUEUE_CHIP_SIZE) {
        //Need to get the state unfortunately to get the current courts info (is there even an open court?)
        const state = await getDashboardState(req.practice, code)
        //If the length of the courts array is less than the number of courts specified when the practice was created, then there is an empty court
        if (state.courts.length !== req.practice.numCourts) {
          //Use map to just get the courtNumber of the currently existing courts objects
          const takenCourts = state.courts.map((court) => court.courtNumber)
          //Use helper function to find the first missing number in the sequence of court numbers so I know what court number to assign to the queue chip
          const emptyCourtNumber = findFirstMissing(takenCourts)
          //Update in DB the queue chip to a status of playing, add the court number in, and update the timestamp
          const update = await queueChips.updateOne(
            { practiceCode: code, _id: updateChip._id },
            {
              $set: {
                status: QUEUE_STATUS.PLAYING,
                courtNumber: emptyCourtNumber,
                playingStartTime: Date.now(),
              },
            },
          );
          //If update fails for some reason, respond with 404
          if (update.modifiedCount === 0) {
            return res.status(404).json({ error: "Queue Chip not found" });
          }          
        }
      }
    } //end else block
    //Regardless of whether a new queue chip was created or an existing one was filled, need to broadcast the updated dashboard state
    const state = await getDashboardState(req.practice, code);
    broadcast(code, { type: "dashboard_state", state });
    return res.status(200).json(state)
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//PATCH endpoint with playerId in payload and practice code and queueChipID as URL parameter
//Route: /api/practice/:code/queue/:queueChipId/enqueue
//Purpose: Takes a player and puts them into a queue chip with status waiting
export async function specificEnqueuePlayer(req, res) {
  const code = req.params.code;
  const queueChipId = req.params.queueChipId
  const body = req.body || {}
  const { playerId } = body;
  if (!isValidId(playerId)) {
    return res.status(400).json({ error: "Invalid playerId in PATCH request payload" });
  }
  if (!isValidId(queueChipId)) {
    return res.status(400).json({error: "Invalid queueChipId in URL"})
  }
  try {
    const pid = new ObjectId(playerId)
    const alreadyInQueue = await queueChips.findOne({
      practiceCode: code, 
      status: {$in: [QUEUE_STATUS.WAITING, QUEUE_STATUS.PLAYING]}, 
      players: {$in: [pid]}
    })
    if (alreadyInQueue) {
      return res.status(409).json({error: "You're already in the queue or on a court"})
    }

    //Check that player is in the specified practice because if not I want to respond with a 400 status
    const playerInPractice = req.practice.players.some((player) => player.id.toString() === playerId)

    if (!playerInPractice) {
      return res.status(400).json({error: "Given playerId is not in specified practice"})
    }

    //Check that player who is trying to queue up is not already in a party, in that case there is a different way to queue up
    const partyState = await getPartiesState(req.practice, code)
    //Flat map nested structure to be just an array of new ObjectId('xhjfhrgujrgf')
    const partyPlayersIds = partyState.parties.flatMap((party) => party.players.map((player) => player.id))
    //Note usage of .equals since comparing two objects instead of just comparing the string ObjectIds
    const alreadyInParty = partyPlayersIds.some((id) => id.equals(pid))
    if (alreadyInParty) {
      return res.status(409).json({error: "Given playerId is already in a party and thus cannot be enter into the provided queue chip"})
    }

    const qid = new ObjectId(queueChipId)

    const updateChip = await queueChips.findOneAndUpdate(
      //FILTER object
      {
        _id: qid,
        practiceCode: code,
        status: QUEUE_STATUS.WAITING,
        $expr: { $lt: [{ $size: "$players" }, MAX_QUEUE_CHIP_SIZE] },
      },
      {
        $push: { players: pid },
      },
      {
        returnDocument: "after",
      }
    )
    if (!updateChip) {
      return res.status(404).json({error: "Queue Chip of specified ID not found, therefore nothing updated and player not enqueued. It is possible the specified queueChip is full, not associated with the given practice, or does not have a status of WAITING"})
    }
    //If updateChip exists, then it successfully enqueued the player into that specific queue chip and now need to check a) is that queue chip now full and b) is there an empty court?
    else {
      if (updateChip.players.length === MAX_QUEUE_CHIP_SIZE) {
        const state = await getDashboardState(req.practice, code)
        if (state.courts.length !== req.practice.numCourts) {
          //If there is an empty court, find that court number using a helper function and update the queue chip accordingly
          const takenCourts = state.courts.map((court) => court.courtNumber)
          const emptyCourtNumber = findFirstMissing(takenCourts)
          const update = await queueChips.updateOne(
            {practiceCode: code, _id: updateChip._id},
            {
              $set: {
                status: QUEUE_STATUS.PLAYING,
                courtNumber: emptyCourtNumber,
                playingStartTime: Date.now()
              }
            }
          );
          if (update.modifiedCount === 0) {
            return res.status(404).json({ error: "Queue Chip not found" });
          }
        }
      }
    } //end block that possibly readies up the queue chip
    const state = await getDashboardState(req.practice, code);
    broadcast(code, { type: "dashboard_state", state });
    return res.status(200).json(state)

  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}

//GET endpoint
//Route: /api/practice/:code/state
//Purpose: gets the current state of the dashboard including courts and queue chips
export async function getState(req, res) {
  //Not sure this endpoint is used by the client, but probably good for testing
  const code = req.params.code;
  try {
    //Main logic is in getDashboardState helper function
    const state = await getDashboardState(req.practice, code);
    return res.status(200).json(state);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//POST endpoint with queueChipId in the payload body
//Route: /api/practice/:code/game/end
//Purpose: This ends the game of the given queueChip and takes the queue chip at the top of the queue and puts it on the court that now has an open spot
export async function endGame(req, res) {
  //4 step process:
  //1: set queueChip with given ID to COMPLETED status (yes for now deciding to keep queue chips around but they are deleted at the end of a practice)
  //2: Find oldest queue chip with status of waiting
  //3: Set that queue chip's status to playing
  //4: Get updated state
  const code = req.params.code;
  const body = req.body || {}
  const { queueChipId } = body;
  if (!isValidId(queueChipId)) {
    return res.status(400).json({error: "Invalid queueChipId in POST request payload"})
  }

  const qid = new ObjectId(queueChipId)

  try {
    const specifiedChip = await queueChips.findOne({_id: qid})
    if (!specifiedChip) {
      return res.status(404).json({error: "Queue Chip not found"})
    }
    if (specifiedChip.status !== QUEUE_STATUS.PLAYING) {
      return res.status(400).json({error: "Specified Queue Chip is not currently playing"})
    }
    
    const courtNumber = specifiedChip.courtNumber

    //Update given queue chip to status of completed
    const update_court = await queueChips.updateOne(
      { practiceCode: code, _id: qid },
      {
        $set: {
          status: QUEUE_STATUS.COMPLETED,
          courtNumber: null,
          playingStartTime: null,
        },
      },
    );
    //I don't see a scenario in which this would happen since I am already checking that the queue chip exists and practice code exists but it is a good check to have just in case
    if (update_court.modifiedCount === 0) {
      return res.status(404).json({ error: "No queue chip has been modified" });
    }

    //DESIGN CHOICE: only readies queue chips that are full as defined by the constant, which means there could theoretically be no queue chips left to be readied but that is ok because that could also happen if no one is in the queue. Just going to result in an empty court
    //Take first queue chip that has a status of waiting with 4 players and make it playing
    const ready_chip = await queueChips.updateOne(
      {
        practiceCode: code,
        status: QUEUE_STATUS.WAITING,
        $expr: { $eq: [{ $size: "$players" }, MAX_QUEUE_CHIP_SIZE] },
      },
      {
        $set: {
          status: QUEUE_STATUS.PLAYING,
          courtNumber: courtNumber,
          playingStartTime: Date.now(),
        },
      },
    );
    const newState = await getDashboardState(req.practice, code);
    broadcast(code, { type: "dashboard_state", state: newState });
    return res.status(200).json(newState)
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

//POST endpoint with playerId in payload
//Route: /api/practice/:code/queue/leave
//Purpose: Removes player from the queue chip they are in and delete the queue chip if it now has 0 players
export async function leaveQueue(req, res) {
  const code = req.params.code;
  const body = req.body || {}
  const { playerId } = body;
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload"})
  }
  const pid = new ObjectId(playerId)

  try {
    //If queueChip is waiting, is associated with the given practice code, and has the given player in it, then pull that player from the queue chip
    //Only doing updateOne since each player can only be in 1 queue chip at a time so only need to leave / update 1 queue chip
    const result = await queueChips.updateOne({
      practiceCode: code,
      status: QUEUE_STATUS.WAITING,
      players: {$in: [pid]}
    }, {
      $pull: {players: pid}
    })
    if (result.modifiedCount === 0) {
      return res.status(404).json({error: "Queue Chip with specified player not found"})
    }
    //If it finds a queue chip with 0 players, then delete it
    //Only doing deleteOne since I am just changing 1 queue chip above and that is the only way to reduce the amount of players in a queue chip so there should only ever be 1 queue chip at a time with 0 players
    const delete_result = await queueChips.deleteOne({
      practiceCode: code,
      status: QUEUE_STATUS.WAITING,
      players: { $size: 0 }
    })
    const newState = await getDashboardState(req.practice, code);
    broadcast(code, { type: "dashboard_state", state: newState });
    return res.status(200).json(newState)
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

//POST request with playerId in payload and practice code as URL parameter
//Route: /api/practice/:code/player/appointadmin
//Purpose: appoints the given player to be an admin by updating the practice's list of admins
export async function appointAdmin(req, res) {
  const code = req.params.code;
  const body = req.body || {}
  const { playerId }  = body
  //Standard validation check for playerId from payload
  if (!isValidId(playerId)) {
    return res.status(400).json({error : "Invalid playerId in POST request payload"})
  }
  
  //Check if playerId is already an admin
  if (req.practice.admins.some((id) => id.toString() === playerId)) {
    return res.status(400).json({error : "playerId in POST request payload is already an admin"})
  }

  try {
    //Need to do findOneAndUpdate to get the updated practice to pass into the getDashboardState function so I get the updated state to respond with and broadcast
    const updatedPractice = await practices.findOneAndUpdate({code: code}, {$push: {admins: new ObjectId(playerId)}}, {"returnDocument" : "after"})
    const newState = await getDashboardState(updatedPractice, code);
    broadcast(code, { type: "dashboard_state", state: newState });
    return res.status(200).json(newState)
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

//--------------------PARTY ENDPOINTS---------------------------------

//POST endpoint with playerId of player creating the party in the payload and practice code as URL parameter
//Route: /api/practice/:code/party/create
//Purpose: create a new party which is a way for players to play with their friends
export async function createParty(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const { playerId } = body
  //Standard validation check for playerId
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload" })
  }
  const pid = new ObjectId(playerId)
  try {
    //Check player is not already in a party
    const existing = await parties.findOne({
      practiceCode: code,
      players: {$in: [pid]},
    });
    if (existing) {
      return res.status(400).json({ error: "Player is already in a party" });
    }
    //Create new party
    await parties.insertOne({
      practiceCode: code,
      leaderId: pid,
      players: [pid],
      requests: [],
      createdAt: new Date(),
    });
    
    //Get updated state of parties and broadcast it to other users using websocket
    const partyState = await getPartiesState(req.practice, req.params.code)
    broadcast(code, { type: "party_state", partyState });
    return res.status(200).json(partyState)
  } catch (err) {
    //Duplicate key error code
    if (err.code === 11000) {
      return res.status(400).json({ error: "Tried to create a party with the player in it, but player is already in a party" });
    }
    return res.status(500).json({ error: err.message });
  }
}

//GET endpoint
//Route: /api/practice/:code/parties
//Purpose: Similar to getState but for parties, returns all parties with usernames connected to player IDs
export async function getParties(req, res) {
  //I don't think the client is currently using this endpoint but it is nice to have
  try {
    //Bulk of the code for this endpoint is in the helper function from helpers.js
    const partyState = await getPartiesState(req.practice, req.params.code)
    return res.status(200).json(partyState)
  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}

//POST endpoint with playerId in payload, this is the ID of the player requesting to join the party specified by the partyId in URL (also have the practice code as a URL parameter)
//Route: /api/practice/:code/party/:partyId/request
//Purpose: sends a join request to a party leader indicating the current player wants to join that party
export async function requestJoinParty(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const { playerId } = body
  //Standard validation check
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload"})
  }
  const pid = new ObjectId(playerId)
  try {
    //Check if player is already in a party
    const existing = await parties.findOne({practiceCode: code, players: {$in: [pid]}});
    if (existing) {
      return res.status(400).json({ error: "Player is already in a party, leave current party in order to request to join a new one" });
    }
    //Check if player is already in a WAITING or PLAYING queue chip (don't think this currently possible with UI more of a just in case check)
    const alreadyInQueue = await queueChips.findOne({
      practiceCode: code, 
      status: {$in: [QUEUE_STATUS.WAITING, QUEUE_STATUS.PLAYING]}, 
      players: {$in: [pid]}
    })
    if (alreadyInQueue) {
      return res.status(409).json({error: "You cannot request to join this party because you're already in the queue or on a court"})
    }
    //Just updating 1 party since you can only request to join 1 party at a time
    const result = await parties.updateOne(
      //FILTER: id, have not already requested to join this party, and party has capacity
      {
        _id: req.party._id,
        "requests.playerId": {$ne: pid},
        $expr: {$lt: [{$size: "$players"}, MAX_PARTY_SIZE]}
      },
      //ACTION: push new requests object into DB including the ID of the player who made the request and the timestamp of the request
      {$push: {requests: {playerId: pid, requestedAt: new Date()}}}
    )
    if (result.matchedCount === 0) {
      return res.status(400).json({error : "Party is full or request was already sent"})
    }
    //Broadcast new party state to all other users using the websocket
    const partyState = await getPartiesState(req.practice, code)
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json(partyState)
  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}

//POST endpoint with playerId in payload (id of the player cancelling the request) and practice code and party id as URL parameters
//Route: /api/practice/:code/party/:partyId/request/cancel
//Purpose: to cancel an already sent join request
export async function cancelJoinRequest(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const { playerId } = body

  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload"})
  }

  const pid = new ObjectId(playerId)
  try {
    //Update one party by pulling the request from the request array in the party document
    const result = await parties.updateOne({_id: req.party._id}, {$pull: {requests: {playerId: pid}}})
    if (result.modifiedCount === 0) {
      return res.status(400).json({error: "Player has not requested to join specified party so there is no request to cancel"})
    }

    //Get updated state and broadcast it to the websocket so all users connected can see the change
    const partyState = await getPartiesState(req.practice, code)
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json(partyState)
  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}

//PATCH endpoint with party leader player ID (the one who has to accept the request), playerId of player who requested to join party
//Route: /api/practice/:code/party/:partyId/request/accept
//Purpose: allows the party leader to accept a request to join their party
export async function acceptJoinRequest(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const {leaderId, playerId} = body

  //Standard validation checks
  if (!isValidId(leaderId)) {
    return res.status(400).json({error : "Invalid leaderId in PATCH request payload"})
  }
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in PATCH request payload"})
  }

  const lid = new ObjectId(req.body.leaderId)
  const pid = new ObjectId(req.body.playerId)

  //If the party leader ID for the specified party does not match payload party ID, then respond with a 403 status
  if (!req.party.leaderId.equals(lid)) {
    return res.status(403).json({error: "Only the party leader can accept request"})
  }
  try {
    //One atomic update: only works if the request exists and the party still has room
    //Specifying it is atomic since it is doing two operations, admitting into the party and pulling the request
    const updated = await parties.findOneAndUpdate(
      {
        _id: req.party._id,
        "requests.playerId": pid,
        $expr: {$lt: [{$size: "$players"}, MAX_PARTY_SIZE]}
      },
      {
        $push: {players: pid},
        $pull: {requests: {playerId: pid}}
      },
      {returnDocument: "after"}
    
    )
    if (!updated) {
      return res.status(400).json({error : "Request not found or party is full"})
    }
    //If party is now full and there are still outstanding join requests, remove them
    if (updated.players.length === MAX_PARTY_SIZE && updated.requests.length !== 0) {
      await parties.updateOne({_id: req.party._id}, {$set: {requests: []}})
    }
    //Player is in a party now, so cancel their requests to every other party
    await parties.updateMany({practiceCode: code}, {$pull: {requests: {playerId: pid}}})
    //Get updated state and broadcast it to the websocket
    const partyState = await getPartiesState(req.practice, code)
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json(partyState)

  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({error : "Player already joined another party"})
    }
    return res.status(500).json({error : err.message})
  }
}

//PATCH endpoint with party leader player ID (the one who has to reject the request), playerId of player who requested to join party
//Route: /api/practice/:code/party/:partyId/request/reject
//Purpose: allows the party leader to reject a request to join their party
export async function rejectJoinRequest(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const {leaderId, playerId} = body

  //Standard validation checks
  if (!isValidId(leaderId)) {
    return res.status(400).json({error : "Invalid leaderId in PATCH request payload"})
  }
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in PATCH request payload"})
  }

  const lid = new ObjectId(req.body.leaderId)
  const pid = new ObjectId(req.body.playerId)

  //If the party leader ID for the specified party does not match payload party ID, then respond with a 403 status
  if (!req.party.leaderId.equals(lid)) {
    return res.status(403).json({error: "Only the party leader can accept request"})
  }
  try {
    await parties.updateOne({_id: req.party._id}, {$pull: {requests: {playerId: pid}}})
    const partyState = await getPartiesState(req.practice, code)
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json(partyState)
  } catch (err) {
    return res.status(500).json({error: err.message})
  }
}

//POST endpoint with playerId of player who wants to leave the party in the payload and practice code and partyId as URL parameters
//Route: /api/practice/:code/party/:partyId/leave
//Purpose: allows user to leave the party they are currently in and supports appointing a new party leader if the current party leader leaves the party
export async function leaveParty(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const { playerId } = body
  //Standard validation check
  if (!isValidId(playerId)) {
    return res.status(400).json({error: "Invalid playerId in POST request payload"})
  }

  const pid = new ObjectId(playerId)
  //Check player is in the specified party
  if (!req.party.players.some((id) => id.equals(pid))) {
    return res.status(400).json({error : "Player is not in this party"})
  }
  //Get an array of the remaining players in the party (basically just excluding current player from the party)
  const remaining = req.party.players.filter((id) => !id.equals(pid))
  try {
    //If no one is left in the party, can delete the party document
    if (remaining.length === 0) {
        await parties.deleteOne({_id: req.party._id})
    //If there is people left in the party, don't want to delete entire party document just want to remove the player from the party
    } else {
      //If the player leader is the person trying to leave the party, change newLeaderId to the first remaining player
      if (req.party.leaderId.equals(pid)) {
        const newLeaderId = remaining[0]
        await parties.updateOne({_id: req.party._id}, {$pull: {players: pid}, $set: {leaderId: newLeaderId}})
      //If the player leader is NOT the person trying to leave the party, just pull the player from the party and do not change the leader
      } else {
        await parties.updateOne({_id: req.party._id}, {$pull: {players: pid}})
      }
    }
    //Get updated party state and broadcast it to the websocket
    const partyState = await getPartiesState(req.practice, code)
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json(partyState)
  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}

//POST endpoint with party leaderID in payload and URL parameters of practice code and partyId
//Route: /api/practice/:code/party/:partyId/enqueue
//Purpose: to place a party into a waiting queue chip, also subsequently deletes the party
export async function enqueueParty(req, res) {
  const code = req.params.code
  const body = req.body || {}
  const { leaderId } = body

  if (!isValidId(leaderId)) {
    return res.status(400).json({error: "Invalid party leaderId in POST request payload"})
  }

  const lid = new ObjectId(leaderId)
   if (!req.party.leaderId.equals(lid)) {
    return res.status(403).json({error : "Only the party leader can put the party in the queue"})
  }
  const partyPlayers = req.party.players
  try {
    //Find a WAITING queue chip in the practice with space for the party and push the players into that queue chip
    const updateChip = await queueChips.findOneAndUpdate({
        practiceCode: code,
        status: QUEUE_STATUS.WAITING,
        $expr: {$lte: [{$size: "$players"}, MAX_PARTY_SIZE - partyPlayers.length]}
      },
      {$push: {players: {$each: partyPlayers}}},
      {sort: {createdAt: 1}, returnDocument: "after"})
    //Need to create this qid variable to be used in case I need to update the queue chip I just found and updated
    //Can't just do updateChip._id because it may not succeed, we may be creating a new queue chip from scratch instead
    let qid;
    //If the DB could not find a queue chip to update, then create a new queue chip
    if (!updateChip) {
      const insertedChip = await queueChips.insertOne({
        practiceCode: code,
        players: partyPlayers,
        status: QUEUE_STATUS.WAITING,
        createdAt: new Date(),
        courtNumber: null,
        playingStartTime: null
        })
      //Save qid
      qid = insertedChip.insertedId
    }
    //If updateChip exists, then can extract the ID from it
    else {
      qid = updateChip._id
    }
    //If party fills an entire queue chip or the updateChip is now full, then need to consider readying up the queue chip
    //Note safeguard of checking updateChip exists before trying to get the .players attribute on it since this code is intentionally not scoped to an else block attached to if (!updateChip) since there are scenarios I want this code to run even if a new queue chip is just created
    if (partyPlayers.length === MAX_QUEUE_CHIP_SIZE || (updateChip && updateChip.players.length === MAX_QUEUE_CHIP_SIZE)) {
      const state = await getDashboardState(req.practice, code)
      //If there is a court slot available, ready up the queue chip by updating it with the appropriate court number (found using helper function)
      if (state.courts.length !== req.practice.numCourts) {
        const takenCourts = state.courts.map((court) => court.courtNumber)
        const emptyCourtNumber = findFirstMissing(takenCourts)
        const update = await queueChips.updateOne(
          {practiceCode: code, _id: qid},
          {
            $set: {
              status: QUEUE_STATUS.PLAYING,
              courtNumber: emptyCourtNumber,
              playingStartTime: Date.now()
            }
          }
        );
        if (update.modifiedCount === 0) {
          return res.status(404).json({ error: "Queue Chip not found" });
        }
      }
    }
    //For now, delete the party after it has been queued
    //TODO: change this behavior
    const result = await parties.deleteOne({_id: req.party._id})
    //Get dashboard state and parties state at once, need both since parties and queue chips changing
    const [state, partyState] = await Promise.all([getDashboardState(req.practice, code), getPartiesState(req.practice, code)])
    //Broadcast to websocket the new dashboard and party state
    broadcast(code, { type: "dashboard_state", state});
    broadcast(code, {type: "party_state", partyState})
    return res.status(200).json({state, partyState})
  } catch (err) {
    return res.status(500).json({error : err.message})
  }
}