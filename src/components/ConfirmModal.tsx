import { useEffect, useRef } from "react";

type ConfirmModalProps = {
	open: boolean;
	message: string | undefined;
	confirmLabel?: string;
	cancelLabel?: string;
	onConfirm: () => void;
	onCancelFunction: () => void;
};

export function ConfirmModal({
	open,
	message,
	confirmLabel = "Yes",
	cancelLabel = "No",
	onConfirm,
	onCancelFunction,
}: ConfirmModalProps) {
	//Using useRef to manipulate the DOM of the element that has the ref attribute attached to this variable
	const dialogRef = useRef<HTMLDialogElement>(null);

	//Everytime open boolean changes, run this code to either open or close the dialog modal using the DOM methods showModal() and close()
	useEffect(() => {
		const dialog = dialogRef.current;
		//Protects against edge case where ref hasn't mounted yet
		if (!dialog) return;

		//If modal should be open according to boolean state and isn't open according to DOM, then open it
		//Note usage of showModal instead of show method because show method is non-modal meaning user can still interact with webpage around the dialog, but with showModal is focused trapped on that dialog
		if (open && !dialog.open) {
			dialog.showModal();
			//If modal should be closed according to boolean state and is open according to DOM, then close it
		} else if (!open && dialog.open) {
			dialog.close();
		}
		//Note open is in dependency array of useEffect
	}, [open]);

	return (
		//biome-ignore lint/a11y/useKeyWithClickEvents: DOM dialog element has intrinsic keyboard handler where pressing escape button closes the modal, no need to type code to implement this behavior
		<dialog
			ref={dialogRef}
			onCancel={(e) => {
				e.preventDefault();
				onCancelFunction();
			}}
			onClick={(e) => {
				//Note the importance of saying e.target instead of e.currentTarget, e.currentTarget is the element that has the onClick prop attached while e.Target is the exact element where the click event originated from
				//This distinction is important because if the user clicks on the button or any text inside the dialog, the e.target is the <button> or <p> tag but e.currentTarget would still be the dialog tag since that has the onClick handler
				//So if this was e.currentTarget === dialogRef.current then it would close for any click
				//But by doing e.target it only closes when the user clicks on a dialog element, which in this case corresponds to clicking outside the modal by clicking the dimmed backdrop
				if (e.target === dialogRef.current) {
					onCancelFunction();
				}
			}}
			className="m-auto w-full max-w-md rounded-xl border border-th bg-th-card p-6 text-th-heading shadow-xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-xs"
		>
			<h2 className="text-2xl font-bold">Confirm</h2>
			<p className="mt-2 text-base leading-relaxed text-th-muted">{message}</p>
			<div className="mt-6 flex justify-between">
				<button
					type="button"
					onClick={onCancelFunction}
					className="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-xl font-bold hover:bg-red-600/75 text-white"
				>
					{cancelLabel}
				</button>
				<button
					type="button"
					onClick={onConfirm}
					className="cursor-pointer rounded-lg bg-[#16a34a] px-4 py-2 text-xl font-bold hover:bg-[#15803d] text-white"
				>
					{confirmLabel}
				</button>
			</div>
		</dialog>
	);
}
