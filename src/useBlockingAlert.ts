import { useState } from "react";
import type { ErrorModalState } from "./types";

//This custom hook is to allow for displaying an error modal with a Promise so displaying it can be awaited just like how the original window.alert is blocking
export function useBlockingAlert() {
	//Use state starts at null since modal starts closed and with no title or message
	const [alertState, setAlertState] = useState<ErrorModalState>(null);

	//Defining show alert function which takes in a title and message and outputs a Promise
	const showAlert = (title: string, message: string): Promise<void> => {
		//The resolve is a function associated with this new Promise that can resolve this specific Promise, and I'm passing to the state to be called later
		return new Promise((resolve) => {
			setAlertState({
				title,
				message,
				resolve,
			});
		});
	};

	//All this function does is resolve the Promise and remove the modal from view by setting the state to null
	const handleClose = () => {
		if (alertState?.resolve) {
			alertState.resolve();
		}
		setAlertState(null);
	};

	//Custom hook returns object which gets destructured into 4 keys
	return {
		title: alertState?.title,
		message: alertState?.message,
		showAlert,
		handleClose,
	};
}
