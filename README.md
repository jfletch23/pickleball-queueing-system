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

# Future Work

- Server Changes
  - Go through types file and consider changing some server responses to exclude attributes
  - Consider changing catch all endpoint to not just use dist build folder
  - Make sure to check Google Doc comments after doing the above steps for anything else I should do
- Fix dark mode with new open Court cards and selected yellow queue chip
- Fix bug where when you end a game it initially has a duration of -1:-1
- Look into "as DashboardState" lines and if I need to add them to instances where they don't exist or remove them from instances where they do exist
- Allow parties to enqueue into specific queue chips that have space
- Make way to reveal password on login page (like a little eye button)
- Make practice code a button that when you click on it copies it into user's clipboard
- Possibly send a message when the user has been rejected from a party (note case where user is rejected because party is full)
- Comment code fully
- Get notifications fully tested and working
- Handle what happens to parties once they are playing
- Make alert modals instead of using window.alert
- Add in skill level
- Improve seed data
