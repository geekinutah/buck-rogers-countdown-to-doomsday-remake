import Foundation
import Speech

guard CommandLine.arguments.count == 2 else {
    fputs("usage: transcribe.swift <audio.wav>\n", stderr)
    exit(2)
}

let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
    fputs("no recognizer\n", stderr)
    exit(1)
}

let request = SFSpeechURLRecognitionRequest(url: url)
request.shouldReportPartialResults = false
recognizer.recognitionTask(with: request) { result, error in
    if let error = error {
        fputs("error: \(error.localizedDescription)\n", stderr)
        exit(2)
    }
    if let result = result, result.isFinal {
        print(result.bestTranscription.formattedString)
        exit(0)
    }
}
DispatchQueue.main.asyncAfter(deadline: .now() + 45) {
    fputs("timeout\n", stderr)
    exit(3)
}
RunLoop.main.run()
