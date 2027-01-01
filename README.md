# <img src="ReadMeLogo.png" width="35" style="vertical-align: text-bottom" /> gMaelstrom - gMail clone with enhanced workflows

<img src="readme.png" width="700" />

## 💾 Install 
1. clone the repo
1. create & paste in your [google api access credentials](readme_google_auth.md)

## 🚀 Run 
 - run_dev.ps1 - launches via npm web dev server
 - run_build.ps1 - launches via a full compile and 'caddy' web server

## ⚡ Features 
Component | Notes
--- | ---
Calendar | add email to calendar
Dark mode | fair amount of effort to map all the various css color patterns to RGB *contrast* based equivalents in dark mode
Save to PDF - true attachments | I didn't even realize gmail.com's native print-to-pdf only embeds links back into gmail for attachements, which doesn't really archive them since the emails can be deleted... gMaelstrom prompts for the PDF after saving so it can truly embed attachments
Strip ad-redirects | patterns can be defined under Settings menu to clean up email links so we're not redirected through advertisement tracking servers

## 🛠️ Tech Stack 
Component | Notes
--- | ---
React | currently v19.1
Typescript | I am a fan of the basic guard rails provided by strong typing
[RSBuild](https://rsbuild.rs/)  | bundler/transpiler (seems to be a great modern CRA alternative)
| <li style="margin-left: 3em">[pluginTypeCheck](https://github.com/rspack-contrib/rsbuild-plugin-type-check) | for typescript syntax checking (see in rsbuild.config.ts)
MUI component library | Copilot chose this based on my prompt. I'm not previously familiar but believe in having some UI library to standardize everything.
GMail API | using the modern google recommend approach of authentication by loading GSI (Google Identity Services) via script tag; and call the gmail api via REST returning into typed datastructures
simple Context based data stores | 'nuf said, the industry punted on redux long ago


## ✅ To-Do's 
1. Search Functionality: Add a search bar to filter emails by sender, subject, or content.
1. Email Composition: Add a full-featured email composition interface.
