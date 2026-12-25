import { IconArrowNarrowRight, IconEye, IconEyeOff } from "@tabler/icons-react";
import { type SubmitEvent, useState } from "react";
import { ErrorModal } from "@/components/ErrorModal";
import type { ErrorModalState, User } from "../types";

type AuthMode = "join" | "create";

interface LoginPageProps {
	onEnter: (user: User, practiceCode: string, numCourts: number) => void;
}

export default function LoginPage({ onEnter }: LoginPageProps) {
	const [mode, setMode] = useState<AuthMode>("join");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [practiceCode, setPracticeCode] = useState("");
	const [numCourts, setNumCourts] = useState(4);
	//Use state for displaying error modal, starts at null so modal is not displayed by default
	const [error, setError] = useState<ErrorModalState>(null);

	async function handleSubmit(e: SubmitEvent<HTMLFormElement>) {
		e.preventDefault();
		if (username.length > 25) {
			setError({
				title: "Alert",
				message: "Username must be less than 26 characters",
			});
			return;
		}
		if (mode === "create") {
			try {
				const create_practice = await fetch("/api/create/practice", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
					},
					body: JSON.stringify({
						username: username,
						password: password,
						numCourts: numCourts,
					}),
				});
				if (create_practice.status === 201) {
					const practice = await create_practice.json();
					//Only will be 1 player in the practice players array since just created the practice
					//Practice.players[0] object includes id, username, password
					const player = practice.players[0];
					//By creating a new object I am excluding password and making it an explict User object
					const user: User = { id: player.id, username: player.username };
					const code: string = practice.code;
					onEnter(user, code, numCourts);
				} else {
					throw new Error(
						`Create Practice response not 201, status is ${create_practice.status}`,
					);
				}
			} catch (error) {
				if (error instanceof Error) {
					//Display the error modal with the following message
					setError({
						message: `Error creating a new practice, see message: ${error.message}`,
					});
				} else {
					setError({
						message: "Error creating a new practice, no error message found",
					});
				}
			}
		} //end create mode block
		else if (mode === "join") {
			try {
				const join_practice = await fetch(
					`/api/practice/${practiceCode}/join`,
					{
						method: "POST",
						headers: {
							"Content-Type": "application/json",
						},
						body: JSON.stringify({ username: username, password: password }),
					},
				);
				//Creating a new user
				if (join_practice.status === 201) {
					const result = await join_practice.json();
					const user: User = result.user;
					const code: string = result.code;
					//Choosing to not use the numCourts useState for consistency since I also don't use the practiceCode useState above with the code variable
					const courtNum: number = result.numCourts;
					onEnter(user, code, courtNum);
				}
				//Logging in as a pre-existing user
				else if (join_practice.status === 200) {
					const output = await join_practice.json();
					const code: string = output.code;
					const user: User = output.user;
					//Choosing to not use the numCourts useState for consistency since I also don't use the practiceCode useState above with the code variable
					const courtNum: number = output.numCourts;
					onEnter(user, code, courtNum);
				} else if (join_practice.status === 400) {
					const { error } = await join_practice.json();
					if (error === "Wrong password entered") {
						setError({
							title: "Alert",
							message:
								"Wrong password entered! If you are trying to create an account, this username already exists.",
						});
						setPassword("");
					} else {
						throw new Error(error);
					}
				} else if (join_practice.status === 404) {
					setPracticeCode("");
					throw new Error(
						`Invalid practice code, join practice has a status of 404`,
					);
				} else if (!join_practice.ok) {
					throw new Error(
						`Join Practice response not ok, status is ${join_practice.status} `,
					);
				}
			} catch (error) {
				if (error instanceof Error) {
					setError({
						message: `Error joining practice, see message: ${error.message}`,
					});
				} else {
					setError({
						message: "Error joining practice, no message found",
					});
				}
			}
		} //end else block for join mode
	} //end handle submit function

	return (
		<div
			className="min-h-screen flex items-center justify-center p-4"
			style={{ background: "var(--th-login-gradient)" }}
		>
			<div className="w-full max-w-md">
				{/* Branding */}
				<div className="text-center mb-8">
					<div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-white/20 backdrop-blur-sm mb-5 shadow-xl overflow-hidden">
						<img
							src="/pickleball-bat-and-ball-free-vector.jpg"
							alt="Pickleball"
							className="w-full h-full object-cover"
						/>
					</div>
					<h1 className="text-4xl font-extrabold text-white tracking-tight drop-shadow">
						Pickleball Queue
					</h1>
					<p
						className="mt-2 text-lg font-medium"
						style={{ color: "var(--th-login-sub)" }}
					>
						WPI Club Pickleball
					</p>
				</div>

				{/* Card */}
				<div className="bg-th-card rounded-3xl shadow-2xl overflow-hidden">
					{/* Tabs */}
					<div className="flex border-b border-th">
						{(["join", "create"] as AuthMode[]).map((tab) => (
							<button
								key={tab}
								type="button"
								onClick={() => setMode(tab)}
								className={`flex-1 py-3 sm:py-4 text-xs sm:text-sm font-semibold transition-all border-b-2 ${
									mode === tab
										? "tab-th-active"
										: "border-transparent text-th-muted hover:text-th-heading"
								}`}
							>
								{tab === "join" ? "Join Practice" : "Create Practice"}
							</button>
						))}
					</div>

					{/* Form */}
					<form onSubmit={handleSubmit} className="p-5 sm:p-7 space-y-5">
						{/* Username */}
						<div className="space-y-1.5">
							<label
								className="block text-sm font-medium text-th-heading"
								htmlFor="input-username"
							>
								Username
							</label>
							<input
								id="input-username"
								type="text"
								value={username}
								onChange={(e) => setUsername(e.target.value)}
								placeholder="Enter your name"
								required
								className="input-th w-full px-4 py-3 rounded-xl border-2 transition-colors"
							/>
						</div>

						{/* Password */}
						{(mode === "join" || mode === "create") && (
							<div className="space-y-1.5">
								<label
									className="block text-sm font-medium text-th-heading"
									htmlFor="input-password"
								>
									Password
								</label>
								<div className="relative flex w-full items-center">
									<input
										id="input-password"
										type={showPassword ? "text" : "password"}
										value={password}
										onChange={(e) => setPassword(e.target.value)}
										placeholder="Enter password"
										required
										className="input-th w-full px-4 py-3 rounded-xl border-2 transition-colors"
									/>
									<button
										type="button"
										className="absolute right-3 cursor-pointer"
										onClick={() => setShowPassword((prev) => !prev)}
									>
										{showPassword ? (
											<IconEyeOff size={32} />
										) : (
											<IconEye size={32} />
										)}
									</button>
								</div>
							</div>
						)}

						{mode === "join" && (
							<p className="text-center text-xs text-th-muted">
								First time playing today? Enter a new username and password and
								an account will be automatically created for you.
							</p>
						)}

						{/* Practice Code */}
						{mode === "join" && (
							<div className="space-y-1.5">
								<label
									className="block text-sm font-medium text-th-heading"
									htmlFor="input-code"
								>
									Practice Code
								</label>
								<input
									id="input-code"
									type="text"
									value={practiceCode}
									onChange={(e) =>
										setPracticeCode(e.target.value.toUpperCase())
									}
									placeholder="ABC123"
									maxLength={6}
									required
									className="input-th w-full px-4 py-3 rounded-xl border-2 transition-colors uppercase tracking-[0.3em] font-mono text-center text-xl"
								/>
							</div>
						)}

						{/* Number of Courts */}
						{mode === "create" && (
							<div className="space-y-2">
								<fieldset>
									<legend className="block text-sm font-medium text-th-heading mb-2">
										Number of Courts
									</legend>
									<div className="flex gap-2">
										{[2, 3, 4, 6, 8].map((n) => (
											<button
												key={n}
												type="button"
												onClick={() => setNumCourts(n)}
												className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all border-2 ${
													numCourts === n
														? "bg-th-primary border-transparent"
														: "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
												}`}
											>
												{n}
											</button>
										))}
									</div>
								</fieldset>
							</div>
						)}

						{/* Submit */}
						<button
							type="submit"
							className="flex items-center justify-center bg-th-primary w-full py-3.5 rounded-xl text-base font-bold shadow-lg transition-colors"
						>
							<span>
								{mode === "join" ? "Join Practice" : "Create Practice"}
							</span>
							<IconArrowNarrowRight />
						</button>

						<p className="text-center text-xs text-th-muted">
							{mode === "join" &&
								"Get the 6-character practice code from your admin."}
							{mode === "create" &&
								"You'll be admin, you can manage courts and advance the queue."}
						</p>
					</form>
				</div>
				{/*End Card*/}

				{/*Disclaimer Text*/}
				<p
					className="text-center text-xs mt-6"
					style={{ color: "var(--th-login-sub)" }}
				>
					Data resets after each practice
				</p>

				<ErrorModal
					open={error !== null}
					title={error?.title}
					message={error?.message}
					onClose={() => setError(null)}
				/>
			</div>
		</div>
	);
}
