# Sign and talk

A face-to-face conversation page for phones. One person signs ASL using the Sign-to-text feature in Google Gboard, which writes English into the page. The page shows it large, speaks it and keeps the conversation in that browser.

The translation is done by Google's keyboard. This page is independent of Google. Sign-to-text needs a supported phone: https://support.google.com/gboard/answer/17468449

`camera/` is a separate hand and face tracking camera. It reads 10 ASL signs, fingerspelled letters and signs you teach it. It does not translate full ASL sentences.

`gemini/` is an experiment that sends a short clip to the Gemini API with the visitor's own key. No key is stored in this repository. Gemini is not a sign language model and often misreads ASL.
