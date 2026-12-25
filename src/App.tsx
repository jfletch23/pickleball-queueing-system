import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import LoginPage from "@/pages/LoginPage";
import QueuePage from "@/pages/QueuePage";
import ThemePage from "@/pages/ThemePage";
import type { ErrorModalState, ThemeName, User } from "@/types";
import { ErrorModal } from "./components/ErrorModal";

//Authenticated Page can either be queue page or themes page, login page is excluded since it is not an authenticated page
type Page = "queue" | "themes";

export default function App() {
	//User and practiceCode are null at start
	const [user, setUser] = useState<User | null>(null);
	const [practiceCode, setPracticeCode] = useState<string | null>(null);
	const [numCourts, setNumCourts] = useState<number>(4);
	//Loading useState since I am doing a fetch request
	const [loading, setLoading] = useState(true);
	//Use state for error modal
	const [error, setError] = useState<ErrorModalState>(null);
	//Use state for which authenticated page is being displayed to the user
	//Since this is a single page app with only ~3 pages I am not using React router and just using a useState to toggle between what content is displayed
	const [authenticatedPage, setAuthenticatedPage] = useState<Page>("queue");
	//Theme useState, defaults to Forest theme, getting theme from localStorage key userTheme
	const initialTheme =
		(localStorage.getItem("userTheme") as ThemeName) || "forest";
	const [theme, setTheme] = useState<ThemeName>(initialTheme);

	//Function to do a GET request to server to check user's auth status
	const checkAuthStatus = useCallback(async () => {
		try {
			const response = await fetch("/api/auth/status", { cache: "no-store" });
			if (response.status === 401) {
				throw new Error("Not authenticated");
			} else if (!response.ok) {
				throw new Error(
					`Fetch auth status response has status of ${response.status}`,
				);
			}
			const data = await response.json();
			//Data includes UUID and username to construct user object to later set my user use state as
			const user: User = {
				id: data.uuid,
				username: data.username,
			};
			setUser(user);
			setNumCourts(data.numCourts);
			//Last thing data includes is the 6 digit practice code
			setPracticeCode(data.practiceCode);
		} catch (error) {
			if (error instanceof Error) {
				if (error.message === "Not authenticated") {
					setUser(null);
				} else {
					//Display error modal with the following message
					setError({
						message: `Error fetching user's auth status see messsage: ${error.message}`,
					});
				}
			} else {
				setError({
					message: "Error fetching user's auth status, no error message found",
				});
			}
		} finally {
			//Finally block always runs even if an error is caught
			//No longer loading (waiting for fetch request, so can set loading to false)
			setLoading(false);
		}
	}, []);

	//Check auth status upon page load and setTheme to the current value in local storage
	useEffect(() => {
		checkAuthStatus();
	}, [checkAuthStatus]);

	//This code is used for when a user logs out in one tab and has another tab with themselves logged in, it will now automatically update and log the user out
	//This works by using local storage by setting the key auth_changed to the current timestamp whenever the user logs in or logs out
	//If that key has changed, it rechecks auth status
	//Uses an event listener for local storage which is registered on page load in this useEffect
	//Also using this code to change the user theme when it gets changed in 1 tab it gets changed in the other tab
	useEffect(() => {
		const handleStorageChange = (event: StorageEvent) => {
			if (event.key === "auth_changed") {
				checkAuthStatus();
			}
			//Need to check that event.newValue is not null because storage event listener would trigger even when the key gets deleted or cleared
			if (event.key === "userTheme" && event.newValue) {
				setTheme(event.newValue as ThemeName);
			}
		};
		window.addEventListener("storage", handleStorageChange);
		//Return statement for useEffect is for cleaning up by removing event listener when React app is unmounted
		return () => window.removeEventListener("storage", handleStorageChange);
	}, [checkAuthStatus]);

	//Path is used for displaying page not found page when user tries to navigate to a non-valid path (any path not /)
	const path = window.location.pathname;
	const isValidPath = path === "/";

	//UseLayoutEffect is used for toggling the theme, whenever theme use state changes it updates by setting the attribute to be a different theme
	//In index.css it is using an attribute selector (square brackets) based on the value of the data-theme attribute
	useLayoutEffect(() => {
		document.documentElement.setAttribute("data-theme", theme);
	}, [theme]);

	function handleSelectTheme(t: ThemeName) {
		setTheme(t);
		localStorage.setItem("userTheme", t);
		setAuthenticatedPage("queue");
	}

	//Callback function for when user presses the log in button on the log in page
	function handleEnter(u: User, practiceCode: string, numCourts: number) {
		//Update localStorage, so multiple tabs within same browser (have the same cookie) will get updated from log in screen to queue page
		localStorage.setItem("auth_changed", Date.now().toString());
		//Set user and practice to arguments of callback function, will get passed to queue page
		setUser(u);
		setPracticeCode(practiceCode);
		setNumCourts(numCourts);
		//Set page to queue since user has now logged in
		setAuthenticatedPage("queue");
	}

	//Callback function for when user clicks logout button on queue page
	async function handleLogout() {
		//Back to null for user and practice since on login page
		setUser(null);
		setPracticeCode(null);
		//Changes session cookie on server by doing this POST request
		try {
			const logout = await fetch("/api/logout", { method: "POST" });
			if (!logout.ok) {
				throw new Error(`Logging out has status of ${logout.status}`);
			}
		} catch (error) {
			if (error instanceof Error) {
				setError({
					message: `Error logging user out, see message: ${error.message}`,
				});
			} else {
				setError({ message: "Error logging user out, no error message found" });
			}
		}
		//Same concept as above, change local storage value to current timestamp and listener will cause checkAuthStatus to be called
		//Note it is important this happens after the POST request to prevent a race condition
		localStorage.setItem("auth_changed", Date.now().toString());
	}

	//Logic for conditional rendering now

	//If not URL is not a valid path, render the page does not exist page
	if (!isValidPath) {
		return (
			<div
				className="min-h-screen flex items-center justify-center p-4"
				style={{ background: "var(--th-login-gradient)" }}
			>
				<div className="w-full max-w-md">
					<div className="text-center mb-8">
						<div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-white/20 backdrop-blur-sm mb-5 shadow-xl overflow-hidden">
							<img
								src="/pickleball-bat-and-ball-free-vector.jpg"
								alt="Pickleball"
								className="w-full h-full object-cover"
							/>
						</div>
						<h1 className="text-4xl font-extrabold text-white tracking-tight drop-shadow mb-6">
							This page does not exist!
						</h1>
						<a
							href="/"
							className="text-white/80 hover:text-white bg-white/15 hover:bg-white/25 w-full p-3.5 rounded-xl text-base font-bold shadow-lg transition-colors"
						>
							Click here to return home
						</a>
					</div>
				</div>
			</div>
		);
	}

	if (loading) {
		return <p>Loading...</p>;
	}

	return (
		<>
			{user !== null && practiceCode !== null ? (
				authenticatedPage === "themes" ? (
					<ThemePage
						current={theme}
						onSelect={handleSelectTheme}
						onBack={() => setAuthenticatedPage("queue")}
					/>
				) : (
					<QueuePage
						user={user}
						practiceCode={practiceCode}
						numCourts={numCourts}
						onLogout={handleLogout}
						onOpenThemes={() => setAuthenticatedPage("themes")}
					/>
				)
			) : (
				<LoginPage onEnter={handleEnter} />
			)}
			<ErrorModal
				open={error !== null}
				title={error?.title}
				message={error?.message}
				onClose={() => setError(null)}
			/>
		</>
	);
}
