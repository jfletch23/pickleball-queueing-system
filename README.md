# Pickleball Court Queueing System

By Justin Fletcher, Josue Hernandez, Max Gambino, and Casey Pietrusewicz

Initially built for WPI CS 4241 (Webware) Final Project in A Term 2026. Expanded upon later by Justin.

You can find a video demonstration [here](https://youtu.be/hR5E4vDZ-kA) and here is the [link](https://pickleball-queueing-system-3e4e.onrender.com/) to our deployed website

## Description

WPI Club Pickleball has weekly practices in the rec center. There is enough space for 4 courts and 4 people per court, so a total of 16 people. Because more than 16 people show up to the practices, a queue system is necessary.

To address this problem, we designed a web app to function as this queue system, complete with persistent state and a live-updating UI. We also have a party system so you can play with your friends. For accounts, we decided on following a similar model to the app when2meet which associates accounts with an event. We associate our accounts with a practice and when the practice ends all accounts associated with that practice are deleted. We hope after making future refinements for the WPI pickleball club to actually use our app.

## Instructions

Coming soon

## Tech Stack

- React for front-end framework and components
- TypeScript as scripting language
- Tailwind CSS for styling
- Express for back-end server
- MongoDB for storing data
- WS for WebSockets, used for live communication between different instances of the website
- Bruno for testing API endpoints
- Biome for linting and formatting
- Zod for validation and parsing logic

# Future Work

- Fix Pending... in party join request not clear it is a button you can click to cancel your outgoing request
- Fix username border too long for shorter usernames in nav bar on mobile
- Consider making separate alert for when party disbands (everyone leaves) causing pending request to be deleted because right now there is no alert
- Consider making separate alert for when party request is denied due to party being full, right now there is an alert but it does not specify user was denied because party reached capacity
- Allow parties to enqueue into specific queue chips that have space
- Color contrast accessibility checks
- Comment code fully
- Get notifications fully tested and working
- Handle what happens to parties once they are playing
- Add in skill level
- Improve seed data
- Consider adding confirmation dialog when creating a party while you have outgoing request(s) informing the user their outgoing request(s) will be removed when they create a new party
