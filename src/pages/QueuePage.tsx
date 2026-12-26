import {
	IconLogout,
	IconPalette,
	IconTrash,
	IconUserShield,
	IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConfirmModal } from "@/components/ConfirmModal.tsx";
import { ErrorModal } from "@/components/ErrorModal.tsx";
import { useBlockingAlert } from "@/useBlockingAlert.ts";
import { CourtAdminView, CourtCard } from "../components/Court.tsx";
import { PartyLobbyRow } from "../components/Party.tsx";
import {
	QueueEntryDetailView,
	QueueEntryRow,
} from "../components/QueueEntry.tsx";
import {
	type Court,
	type DashboardState,
	DashboardStateSchema,
	DashboardWithPartiesSchema,
	type Party,
	type PartyState,
	PartyStateSchema,
	type QueueChip,
	type User,
} from "../types";
import { useQueueSocket } from "../useQueueSocket";

// Main component

interface QueuePageProps {
	user: User;
	practiceCode: string;
	numCourts: number;
	onLogout: () => void;
	onOpenThemes: () => void;
}

export default function QueuePage({
	user,
	practiceCode,
	numCourts,
	onLogout,
	onOpenThemes,
}: QueuePageProps) {
	//useRef is a React hook that returns a mutable object with a .current attribute, it does not re-render the component when .current changes like a useState would when it gets set
	//Using this hook for sending a notification only when the user is now in a court, so trying to figure out when a derived state has changed from its initial value
	const isInitialSyncDone = useRef(false);
	//States for courts and queue, main state components of page that will change
	const [courts, setCourts] = useState<Court[]>([]);
	const [queue, setQueue] = useState<QueueChip[]>([]);
	//State for current time that gets updated every 1000 milliseconds (every second)
	const [now, setNow] = useState(Date.now());
	//Loading state for displaying a spinner when state is loading
	const [loading, setLoading] = useState(true);
	//Special handlers for using a blocking alert modal to replicate blocking behavior of window.alert
	const { title, message, showAlert, handleClose } = useBlockingAlert();
	//States for opening confirm modal for deleting or leaving practice
	const [deletePracticeConfirmOpen, setDeletePracticeConfirmOpen] =
		useState(false);
	const [leavePracticeConfirmOpen, setLeavePracticeConfirmOpen] =
		useState(false);
	//State for selected queue chip when clicking on a queue chip to get the detailed full page view of the queue chip
	const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
	//Similar to the above state but used for clicking on a court to get the detailed full page view of that court
	const [selectedCourtNumber, setSelectedCourtNumber] = useState<number | null>(
		null,
	);
	//State used to handle what players are admins, basically comes from how in the database we store an array of UUIDS of the admins instead of storing an isAdmin boolean flag with each user
	//Note because this use state has a type of Set, the set needs to be re-defined each time to trigger a state change rather than just mutated by adding an item to the set
	const [promotedAdminIds, setPromotedAdminIds] = useState<Set<string>>(
		new Set(),
	);
	//isAdmin is derived state now, gets recomputed when promotedAdminIds gets recomputed
	//This is better than doing user.isAdmin because that would not get recomputed, though I guess I could make it a useState on its own but I think derived state is better
	const isAdmin = promotedAdminIds.has(user.id);

	//Similar to the courts and queue useStates above but for parties, which is the last dynamic state component of the page
	const [partyLobbies, setPartyLobbies] = useState<Party[]>([]);
	//Two useRef for comparing new party state to old party state, best to use a useRef instead of a useState since this is behind the scenes no UI update is happening
	const previousPartyLobbies = useRef<Party[] | null>(null);
	const cancelledPartyRequestIds = useRef(new Set<string>());

	//Derived state, it is the ID of the queue chip that has the current user, is null if the current user is not in a queue chip
	const userCurrentQueueChipId =
		queue.find((e) => e.players.some((p) => p.id === user.id))?._id ?? null;

	//So this line is basically replacing the useState we had before of saving the party lobbby ID the user is currently in into a useState
	//The problem with this is that it was not persisent enough, on page refresh the useState would go back to null but the other party state data would persist and there would be a mismatch
	//Now this is a derived state because partyLobbies is a useState that gets kept along even with page refreshes through a web socket and useEffect
	const userCurrentPartyLobbyId =
		partyLobbies.find((party) => party.players.some((u) => u.id === user.id))
			?._id ?? null;

	//Sets some use states with the current state as passed into this function
	function applyState(state: DashboardState) {
		setCourts(state.courts);
		setQueue(state.queue);
		//Note need to make a new set instead of mutating current set to get state change to trigger
		setPromotedAdminIds(new Set(state.admins));
		//If useRef object .current is null (meaning first time calling applyState on this page load)
		if (!isInitialSyncDone.current) {
			//Derived state finding if current user ID is on a court
			const initialCourt = state.courts.find((c) =>
				c.players.some((p) => p.id === user.id),
			);
			//prevCourtId is another useRef defined below, setting it to that initial court ID or if the user is not on a court it gets set to null
			prevCourtId.current = initialCourt?._id ?? null;
			//Setting this first useRef object to true, so basically ensures this block of code in the if block only gets run on the first iteration of applyState
			isInitialSyncDone.current = true;
		}
	}

	//Similar use to above applyState function but for party state, needs to be a separate function because I need to call it separately (see useQueueSocket below)
	//This goes back to my server architecture of having a separate getDashboardState function from getPartiesState
	//Also does additional features related to keep tracking of old party state to determine if a join request has been rejected so an alert can be sent to the user
	function applyPartyState(partyState: PartyState) {
		//Get current value of useRef previousPartyLobbies
		const previousParties = previousPartyLobbies.current;
		//When QueuePage is first rendered, this useRef starts at null (because I initialized it with null) so all of this code is skipped
		//If previousParties is not null, then it has some previous data to compare to
		if (previousParties) {
			//First check if the user is even in a party, do not need to send a rejection alert if the user is now in a party (either created their own or got accepted into a party)
			const userIsInParty = partyState.parties.some((party) =>
				party.players.some((player) => player.id === user.id),
			);
			//Find method goes through each Party in the array of the previous partyState and returns a Party that meets the matching criteria or returns undefined if no Party in the array meets the matching criteria
			const rejectedParty = previousParties.find((previousParty) => {
				//previousParty is type Party
				//First check if it had a pending request associated with the current user
				const hadPendingRequest = previousParty.requests.some(
					(request) => request.id === user.id,
				);
				//Look through the current party state and find a specific Party that matches the current one we are checking from the outer find function
				//Basically a check, does this party still exist?
				const currentParty = partyState.parties.find(
					(party) => party._id === previousParty._id,
				);
				//If the party still exists, does the current version of this party still have a pending request for the current user?
				const stillHasPendingRequest = currentParty?.requests.some(
					(request) => request.id === user.id,
				);

				//This is the criteria the find method uses to determine whether to the selected Party element in the array should be returned and saved as rejectedParty constant
				//Can't just return a boolean because need to access for the alert the party leader's name
				return (
					//So we want the Party element if:
					//The user had a pending request out to this party in the last state update
					//AND
					//The user no longer has a pending request out to this party in the current state update
					//AND
					//The current party still exists (because if the party disbanded that doesn't necessarily mean they have been rejected, their request just kinda ceases to exist)
					//AND
					//The user is not currently in a party
					//AND
					//The user has not cancelled the join request themselves
					hadPendingRequest &&
					!stillHasPendingRequest &&
					currentParty !== undefined &&
					//Optional: by commenting this out it means a rejection alert will be sent from rejection on the basis of the party now being full, not necessarily explicitly clicking the reject button on a user
					//currentParty.players.length < 4 &&
					!userIsInParty &&
					!cancelledPartyRequestIds.current.has(previousParty._id)
				);
			});
			//If there is a Party element found, that means the user was rejected from the party and I want to send an alert out to them
			if (rejectedParty) {
				//I believe party leader is always Party.players[0]
				const partyLeaderName = rejectedParty.players[0]?.username ?? "unknown";
				showAlert(
					"Alert",
					`Your request to join ${partyLeaderName}'s party was rejected.`,
				);
			}
		} //end if block checking that useRef is not null

		//Update current attribute on the useRef to be the current party state
		previousPartyLobbies.current = partyState.parties;
		//Update the useState used for displaying the party state
		setPartyLobbies(partyState.parties);
	}

	//Custom react hook for using websockets to update the state
	//See useQueueSocket.ts for more info
	useQueueSocket(practiceCode, {
		onState: (state) => {
			applyState(state);
			setLoading(false);
		},
		onPartyState: applyPartyState,
		onDeleted: async () => {
			//Note usage of await here because I want this to be blocking so it doesn't immediately do onLogout switching screens before the user reads the modal
			await showAlert("Alert", "This practice was ended.");
			onLogout();
		},
		onError: (error) => {
			showAlert("Error", `There was an error with the websocket: ${error}`);
		},
	});

	//Generic helper function to send POST requests to server
	async function post(path: string, body: unknown) {
		try {
			const res = await fetch(`/api/practice/${practiceCode}/${path}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
			const data = await res.json();
			if (!res.ok) {
				throw new Error(
					`Something went wrong while fetching at route ${path}, response has status of ${res.status} and response body has: ${data?.error ?? "error not found in response body"}`,
				);
			}
			//Using Zod for parsing and validation to turn datatype any into DashboardState datatype
			const state = DashboardStateSchema.parse(data);
			//Update page state
			applyState(state);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error with POST function in QueuePage.tsx, see message: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error with POST function in QueuePage.tsx, no message found",
				);
			}
		}
	}

	//Needed to make a separate party post helper function because I don't want to call applyState for the party POST requests, I want to call applyPartyState instead
	async function party_post(partyId: string, path: string, body: unknown) {
		try {
			const res = await fetch(
				`/api/practice/${practiceCode}/party/${partyId}/${path}`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(body),
				},
			);
			const data = await res.json();
			if (!res.ok) {
				throw new Error(
					`Something went wrong while fetching at route ${path}, response has status of ${res.status} and response body has: ${data?.error ?? "error not found in response body"}`,
				);
			}
			//Zod for validation and parsing to change data from any type to PartyState type
			const partyState = PartyStateSchema.parse(data);
			applyPartyState(partyState);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error with party POST function in QueuePage.tsx, see message: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error with party POST function in QueuePage.tsx, no error message found",
				);
			}
		}
	}

	//timer ticks every second
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, []);

	//-----------Handlers--------------------

	//-----------Party System Handlers-------
	async function handleCreateParty() {
		//Can't use party post helper function because I don't need a partyID to create a party
		try {
			const response = await fetch(
				`/api/practice/${practiceCode}/party/create`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ playerId: user.id }),
				},
			);
			const data = await response.json();
			if (!response.ok) {
				throw new Error(
					`Creating the party responded with a status of ${response.status} and response body has an error message of: ${data?.error ?? "no error message found"}`,
				);
			}
			//Zod for validation and parsing to change data from any type to PartyState type
			const partyState = PartyStateSchema.parse(data);
			applyPartyState(partyState);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error creating the party, see message: ${error.message}`,
				);
			} else {
				showAlert("Error", "Error creating the party, no error message found");
			}
		}
	}

	function handleRequestJoinPartyLobby(partyId: string) {
		party_post(partyId, "request", { playerId: user.id });
	}

	function handleCancelPartyJoinRequest(partyId: string) {
		//This useRef is used for determining whether to send an alert to the user saying they have been rejected from the party
		//Without knowing whether the user cancelledit themselves a cancellation looks the same as a rejection
		//So this useRef tells us that the user cancelled the request themselves by adding the ID of the party into a Set
		//Once the request to the endpoint has been processed and any opportunity to potentially send an alert to the user has passed, then delete the ID from the set so a later rejection to this same party can still alert the user
		cancelledPartyRequestIds.current.add(partyId);
		party_post(partyId, "request/cancel", { playerId: user.id }).finally(() =>
			cancelledPartyRequestIds.current.delete(partyId),
		);
	}

	async function handleAcceptPartyJoinRequest(
		partyId: string,
		requesteeId: string,
	) {
		try {
			const response = await fetch(
				`/api/practice/${practiceCode}/party/${partyId}/request/accept`,
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ leaderId: user.id, playerId: requesteeId }),
				},
			);
			const data = await response.json();
			if (!response.ok) {
				throw new Error(
					`Accepting party join request responded with status of ${response.status} and body had message of: ${data?.error ?? "no message found"}`,
				);
			}
			//Zod for validation and parsing to change data from any type to PartyState type
			const partyState = PartyStateSchema.parse(data);
			applyPartyState(partyState);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error accepting party request, see message here: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error accepting party join request, no error message found",
				);
			}
		}
	}

	async function handleRejectPartyJoinRequest(
		partyId: string,
		requesteeId: string,
	) {
		try {
			const response = await fetch(
				`/api/practice/${practiceCode}/party/${partyId}/request/reject`,
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ leaderId: user.id, playerId: requesteeId }),
				},
			);
			const data = await response.json();
			if (!response.ok) {
				throw new Error(
					`Rejecting party join request responded with status of ${response.status} and body had message of: ${data?.error ?? "no message found"}`,
				);
			}
			//Zod for validation and parsing to change data from any type to PartyState type
			const partyState = PartyStateSchema.parse(data);
			applyPartyState(partyState);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error rejecting party request, see message here: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error rejecting party join request, no error message found",
				);
			}
		}
	}

	function handleLeavePartyLobby(partyId: string) {
		//Do not call POST request if user is not currently in a party to leave
		if (userCurrentPartyLobbyId === null) return;

		party_post(partyId, "leave", { playerId: user.id });
	}

	//Can't use party_post helper function because my dashboard state is changing since a queue chip is changing so I need to call applyState
	async function handleEnterQueueFromPartyLobby(partyId: string) {
		try {
			const response = await fetch(
				`/api/practice/${practiceCode}/party/${partyId}/enqueue`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ leaderId: user.id }),
				},
			);
			const data = await response.json();
			if (!response.ok) {
				throw new Error(
					`Enqueuing party responded with ${response.status} and error message of: ${data?.error ?? "no error message found"}`,
				);
			}
			const combinedState = DashboardWithPartiesSchema.parse(data);
			//Need to call applyPartyState to update state with 1 less party (just how the current system is working on the server, may change to make party lobby persist in the future)
			applyPartyState(combinedState.partyState);
			applyState(combinedState.state);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error enqueueing party into queue chip: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error enqueueing party into queue chip: no error message found",
				);
			}
		}
	}

	//---------Other Handlers-----------
	async function confirmDeletePractice() {
		try {
			const res = await fetch(`/api/practice/${practiceCode}/delete`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ playerId: user.id }),
			});

			if (!res.ok) {
				const data = await res.json();
				throw new Error(
					`Deleting practice has response status of ${res.status} and error message of ${data?.error ?? "error message not found"}`,
				);
			}

			onLogout();
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Deleting practice had the following error: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error deleting the practice: no error message found",
				);
			}
		}
	}

	async function handleEndGame(courtId: string) {
		post("game/end", { queueChipId: courtId });
	}

	async function handleMakeAdmin(playerId: string) {
		post("player/appointadmin", { playerId: playerId });
	}

	async function handleJoinSpecificQueueChip() {
		try {
			const res = await fetch(
				`/api/practice/${practiceCode}/queue/${selectedEntryId}/enqueue`,
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ playerId: user.id }),
				},
			);

			const data = await res.json();
			if (!res.ok) {
				throw new Error(
					`Joining specific queue chip has a status of ${res.status} and a message of: ${data?.error ?? "no message found"}`,
				);
			}
			//Update page state
			//Using Zod for validation and parsing to convert any type into DashboardState type
			const state = DashboardStateSchema.parse(data);
			applyState(state);
		} catch (error) {
			if (error instanceof Error) {
				showAlert(
					"Error",
					`Error joining specific queue chip, see message: ${error.message}`,
				);
			} else {
				showAlert(
					"Error",
					"Error joining specific queue chip, no error message found",
				);
			}
		}
	}

	function handleLeaveQueueChip() {
		post("queue/leave", { playerId: user.id });
		//This is when the user leaves the queue chip from the detailed view so need to escape from that detailed view page by setting this state to null
		setSelectedEntryId(null);
	}

	function handleLeaveQueue() {
		post("queue/leave", { playerId: user.id });
	}

	function handleJoinQueue() {
		//Get permission for notifications when user joins the queue, eventually need to make this more robust and get the notification permissions when user is put into a queue chip from a party too or when user clicks on a queue chip detailed view and manually joins the queue chip
		if ("Notification" in window && Notification.permission === "default") {
			Notification.requestPermission();
		}
		post("player/enqueue", { playerId: user.id });
	}

	//Code for notifications, need to use useMemo, useEffect, and useRef in tandem to figure out when derived state updates and not send notification on reload
	//useMemo makes it so this code gets re-run when either courts state or user input changes
	const userCourt = useMemo(() => {
		//This code finds the court object that has the user on it
		return courts.find((c) => c.players.some((p) => p.id === user.id));
	}, [courts, user]);

	//Get current court ID will be a string ID or null if the user is currently not on a court
	const currentCourtId = userCourt?._id ?? null;
	//Initialize a useRef object with the value of that string court ID, so basically prevCourtId.current will be that string ID or null to start
	const prevCourtId = useRef(currentCourtId);

	//useEffect runs whenever currentCourtId or userCourt changes
	useEffect(() => {
		//If isInitialSyncDone is still null, then don't run the below code
		if (!isInitialSyncDone.current) {
			return;
		}
		//If currentCourtId does not equal prevCourtId.current that means courts state has changed (or technically user has changed) and the useMemo function has re-run
		if (currentCourtId !== prevCourtId.current) {
			//If it did not change to null meaning the user got off the court, then it must mean the user has gotten on the court
			//Need to get the entire object and not just the ID in order to be able to reference the court number in the notification body
			if (userCourt) {
				new Notification("You're up!", {
					body: `Head over to Court ${userCourt.courtNumber} and have fun!`,
				});
			}
		}
		//Update useRef current attribute so notification only triggers once
		prevCourtId.current = currentCourtId;
	}, [currentCourtId, userCourt]);

	//Not sure if I need this since it is kind of repeat code but it just gets the court object of the court the user is on, or null if the user is not on any court, also note it is derived state
	const userOnCourt =
		courts.find((c) => c.players.some((p) => p.id === user.id)) ?? null;

	//Getting position of the queue chip user is in, need to add 1 to the index since it starts at 0 but I want to use real language which starts at 1
	//If user is not in a queue chip, then set this value to 0
	//Used for a status banner that only displays when userQueuePosition is greater than 0
	const userQueuePosition =
		userCurrentQueueChipId !== null
			? queue.findIndex((e) => e._id === userCurrentQueueChipId) + 1
			: 0;
	//Amount of courts that have players
	const activeCourtsCount = courts.filter((c) => c.players.length > 0).length;

	// Court admin view
	//If in a selected court and user is an admin
	if (selectedCourtNumber !== null && isAdmin) {
		//Get the court object based on that selected court number
		const selectedCourt = courts.find(
			(c) => c.courtNumber === selectedCourtNumber,
		);
		if (selectedCourt !== undefined && selectedCourt.players.length > 0) {
			return (
				<>
					<CourtAdminView
						court={selectedCourt}
						now={now}
						promotedAdminIds={promotedAdminIds}
						onBack={() => setSelectedCourtNumber(null)}
						onEndGame={() => {
							handleEndGame(selectedCourt._id);
						}}
						onMakeAdmin={handleMakeAdmin}
					/>
					<ErrorModal
						open={message !== undefined}
						title={title}
						message={message}
						onClose={() => handleClose()}
					/>
				</>
			);
		}
	}

	// Queue entry detail view
	if (selectedEntryId !== null) {
		//Get queue chip object from queue chip ID
		const selectedEntry = queue.find((e) => e._id === selectedEntryId);
		if (selectedEntry !== undefined) {
			const position = queue.indexOf(selectedEntry) + 1;
			return (
				<>
					<QueueEntryDetailView
						entry={selectedEntry}
						position={position}
						user={user}
						isAdmin={isAdmin}
						userOnCourt={userOnCourt}
						promotedAdminIds={promotedAdminIds}
						userInParty={userCurrentPartyLobbyId}
						onBack={() => setSelectedEntryId(null)}
						onJoin={() => handleJoinSpecificQueueChip()}
						onLeave={() => handleLeaveQueueChip()}
						onMakeAdmin={handleMakeAdmin}
					/>
					<ErrorModal
						open={message !== undefined}
						title={title}
						message={message}
						onClose={() => handleClose()}
					/>
				</>
			);
		}
	}

	// Main queue view
	return (
		<div className="min-h-screen bg-th-page">
			{/* Header */}
			<header className="bg-th-header shadow-sm sticky top-0 z-10 border-b border-th">
				<div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-4">
					{/* Hidden on phones and tablets */}
					<div className="hidden md:max-lg:hidden sm:flex items-center gap-2 flex-1">
						<img
							src="/pickleball-bat-and-ball-free-vector.jpg"
							alt="Pickleball"
							className="w-8 h-8 object-cover rounded-full"
						/>
						<span className="font-bold text-th-heading text-lg">
							Pickleball Queue
						</span>
					</div>

					<div className="flex flex-1 min-w-0 sm:flex-none items-center gap-1.5 sm:gap-2">
						<div className="sm:flex mr-auto items-center gap-1.5 px-3 py-1.5 bg-th-primary-light rounded-lg">
							{/* Word Practice is hidden on phones and tablets */}
							<span className="hidden sm:flex md:max-lg:hidden text-xs font-medium text-th-primary-light">
								Practice
							</span>
							<span className="font-mono font-bold text-th-primary tracking-widest text-sm">
								{practiceCode}
							</span>
						</div>

						{isAdmin && (
							<span>
								{/* Word Admin is replaced by IconUserShield on phones and tablets */}
								<span className="hidden md:max-lg:hidden sm:inline text-xs font-bold text-th-primary-light bg-th-primary-light px-2 py-1 rounded-full">
									Admin
								</span>
								<IconUserShield className="sm:hidden md:max-lg:inline" />
							</span>
						)}

						{/* Username */}
						<span className="text-sm font-medium text-th-body sm:flex-1 min-w-0 truncate px-2 sm:px-3 py-1.5 rounded-lg border border-th">
							{user.username}
						</span>

						{isAdmin && (
							<button
								type="button"
								onClick={() => setDeletePracticeConfirmOpen(true)}
								className="text-sm font-bold text-red-600 hover:text-white hover:bg-red-500 border border-th hover:border-th-primary transition-colors px-2 sm:px-3 py-1.5 rounded-lg cursor-pointer"
							>
								<IconTrash className="sm:hidden" />
								<span className="hidden sm:inline">End Practice</span>
							</button>
						)}

						<button
							type="button"
							onClick={onOpenThemes}
							className="flex items-center gap-2 text-sm font-medium text-th-muted hover:text-th-primary border border-th hover:border-th-primary px-2 sm:px-3 py-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:bg-th-primary/5 hover:-translate-y-0.5 hover:shadow-sm"
						>
							<IconPalette className="sm:hidden text-th-primary" />
							<IconPalette className="hidden sm:inline text-th-primary" />
							<span className="hidden sm:inline">Themes</span>
						</button>

						<button
							type="button"
							onClick={() => setLeavePracticeConfirmOpen(true)}
							className="text-sm font-medium text-th-muted hover:text-red-500 transition-colors px-2 py-1.5 border border-th hover:border-th-primary rounded-lg cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm"
						>
							<IconX className="sm:hidden" />
							<span className="items-center hidden sm:flex gap-2">
								<IconLogout className="text-th-primary" />
								<span>Log out</span>
							</span>
						</button>
					</div>
				</div>
			</header>

			<main className="max-w-6xl mx-auto px-4 py-6 space-y-6">
				{/* Status Banner */}
				{(userOnCourt !== null ||
					(userCurrentQueueChipId !== null && userQueuePosition > 0)) &&
					(userOnCourt !== null ? (
						<div className="rounded-2xl p-4 flex items-center gap-3 bg-th-primary text-white pointer-events-none">
							<span className="text-2xl sm:text-3xl shrink-0">🏓</span>
							<div className="min-w-0">
								<div className="font-bold text-lg sm:text-xl">
									You're on Court {userOnCourt.courtNumber}!
								</div>
								<div className="text-sm opacity-80">Enjoy your game!</div>
							</div>
						</div>
					) : (
						<div className="rounded-2xl p-4 flex items-center gap-3 queue-banner">
							<span className="text-2xl sm:text-3xl shrink-0">⏳</span>
							<div className="min-w-0">
								<div className="font-bold text-lg sm:text-xl">
									You're #{userQueuePosition} in the queue
								</div>
							</div>
						</div>
					))}

				{/* Loading Spinner */}
				{loading ? (
					<div className="flex items-center justify-center min-h-screen">
						<div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
						<span className="ml-3 text-gray-600">Loading...</span>
					</div>
				) : (
					<div>
						{/* Courts */}
						<section className="mb-4">
							<div className="flex items-center justify-between mb-4">
								<h2 className="text-xl font-bold text-th-heading">Courts</h2>
								<span className="text-sm text-th-muted font-medium">
									{activeCourtsCount}/{numCourts} active
								</span>
							</div>
							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
								{Array.from({ length: numCourts }, (_, i) => {
									const internalCourtNumber = i + 1;
									const currentCourt = courts.find(
										(c) => c.courtNumber === internalCourtNumber,
									);
									if (currentCourt) {
										return (
											<CourtCard
												key={currentCourt.courtNumber}
												court={currentCourt}
												courtNumber={currentCourt.courtNumber}
												now={now}
												isAdmin={isAdmin}
												onEndGame={() => handleEndGame(currentCourt._id)}
												onClick={
													isAdmin
														? () =>
																setSelectedCourtNumber(currentCourt.courtNumber)
														: undefined
												}
											/>
										);
									} else {
										return (
											<CourtCard
												key={internalCourtNumber}
												court={currentCourt}
												courtNumber={internalCourtNumber}
												now={now}
												isAdmin={isAdmin}
												onEndGame={undefined}
												onClick={undefined}
											/>
										);
									}
								})}
							</div>
						</section>

						{/* Party Lobbies */}
						<section className="mb-4">
							<div className="flex items-start justify-between mb-4 gap-3">
								<div>
									<h2 className="text-xl font-bold text-th-heading">
										Party Lobbies
									</h2>
									<p className="text-xs text-th-muted mt-0.5">
										Group up with friends before you join the queue.
									</p>
								</div>
								{userCurrentQueueChipId === null &&
									userOnCourt === null &&
									userCurrentPartyLobbyId === null && (
										<button
											type="button"
											onClick={handleCreateParty}
											className="px-4 py-2 rounded-xl text-sm font-bold border border-th hover:border-th-primary text-th-primary transition-colors cursor-pointer transition-all duration-200 hover:bg-th-primary/5 hover:-translate-y-0.5 hover:shadow-sm"
										>
											🎉 Start a Party
										</button>
									)}
							</div>

							{partyLobbies.length === 0 ? (
								<div className="text-center py-8 border-2 border-dashed border-th rounded-2xl">
									<div className="text-2xl mb-1">🙁</div>
									<div className="font-semibold">No open parties</div>
									<div className="text-th-muted text-xs mt-0.5">
										Start one to play with friends.
									</div>
								</div>
							) : (
								<div className="space-y-3">
									{partyLobbies.map((lobby) => (
										<PartyLobbyRow
											key={lobby._id}
											lobby={lobby}
											isUserLobby={lobby._id === userCurrentPartyLobbyId}
											isPartyLeader={lobby.leaderId === user.id}
											canJoin={
												userCurrentQueueChipId === null &&
												userOnCourt === null &&
												userCurrentPartyLobbyId === null
											}
											hasPendingRequest={lobby.requests.some(
												(request) => request.id === user.id,
											)}
											pendingRequests={lobby.requests}
											onRequestJoin={() =>
												handleRequestJoinPartyLobby(lobby._id)
											}
											onCancelRequest={() =>
												handleCancelPartyJoinRequest(lobby._id)
											}
											onEnterQueue={() =>
												handleEnterQueueFromPartyLobby(lobby._id)
											}
											onLeave={handleLeavePartyLobby}
											onAccept={handleAcceptPartyJoinRequest}
											onReject={handleRejectPartyJoinRequest}
										/>
									))}
								</div>
							)}
						</section>

						{/* Queue */}
						<section>
							<div className="flex items-center justify-between mb-4 flex-wrap gap-3">
								<div className="flex items-center gap-3">
									<h2 className="text-xl font-bold text-th-heading">Queue</h2>
									<span className="text-sm font-bold text-white bg-gray-400 px-2.5 py-0.5 rounded-full">
										{queue.length}
									</span>
								</div>

								<div className="flex gap-2">
									{userCurrentQueueChipId === null &&
										userOnCourt === null &&
										userCurrentPartyLobbyId === null && (
											<button
												type="button"
												onClick={handleJoinQueue}
												className="bg-th-primary px-4 py-2 rounded-xl text-sm font-bold transition-colors cursor-pointer"
											>
												+ Join Solo
											</button>
										)}
									{userCurrentQueueChipId !== null && (
										<button
											type="button"
											onClick={handleLeaveQueue}
											className="px-4 py-2 rounded-xl text-sm font-bold text-red-600 hover:text-white hover:bg-red-500 border border-th hover:border-th-primary transition-colors cursor-pointer"
										>
											Leave Queue
										</button>
									)}
								</div>
							</div>

							{queue.length === 0 ? (
								<div className="text-center py-14 text-th-muted">
									<img
										src="/pickleball-bat-and-ball-free-vector.jpg"
										alt="Pickleball"
										className="w-14 h-14 object-cover rounded-full opacity-30 mx-auto mb-3"
									/>
									<div className="font-semibold text-lg">Queue is empty</div>
									<div className="text-sm mt-1">
										Join the queue to get on a court.
									</div>
								</div>
							) : (
								<div className="space-y-2">
									<p className="text-xs text-th-muted mb-3">
										Tap a group to view or join them.
									</p>
									{queue.map((entry, index) => (
										<QueueEntryRow
											key={entry._id}
											entry={entry}
											position={index + 1}
											isUser={entry._id === userCurrentQueueChipId}
											onClick={() => setSelectedEntryId(entry._id)}
										/>
									))}
								</div>
							)}
						</section>
					</div>
				)}
			</main>
			<ErrorModal
				open={message !== undefined}
				title={title}
				message={message}
				onClose={() => handleClose()}
			/>
			<ConfirmModal
				open={deletePracticeConfirmOpen}
				message="Would you like to end this practice? Ending the practice deletes the queue for everyone and cannot be undone."
				onConfirm={confirmDeletePractice}
				onCancelFunction={() => setDeletePracticeConfirmOpen(false)}
			/>
			<ConfirmModal
				open={leavePracticeConfirmOpen}
				message="Are you sure you want to log out?"
				onConfirm={onLogout}
				onCancelFunction={() => setLeavePracticeConfirmOpen(false)}
			/>
		</div>
	);
}
