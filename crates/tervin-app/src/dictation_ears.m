// The part of dictation that Apple's frameworks may throw from (#1037), called by dictation_mac.rs.
//
// In Objective-C because the shipped build aborts on a panic, and an exception that meets a Rust frame on its
// way to a handler ends the process with every terminal in it. Here nothing of Rust's is between the two.
//
// Classes are looked up by name: dictation_mac.rs loads the frameworks at the first use.

#import <AVFAudio/AVFAudio.h>
#import <Speech/Speech.h>

@interface TervinEars : NSObject
@property(strong) AVAudioEngine *engine;
@property(strong) SFSpeechRecognizer *recogniser;
@property(strong) SFSpeechAudioBufferRecognitionRequest *request;
@property(strong) SFSpeechRecognitionTask *task;
@end
@implementation TervinEars
@end

static void say(char *why, size_t room, NSString *text) {
    strlcpy(why, text.UTF8String ?: "macOS gave no reason", room);
}

/// Close the microphone. With `cancel`, what was heard is thrown away too.
void tervin_dictation_shut(void *handle, bool cancel) {
    TervinEars *ears = (__bridge TervinEars *)handle;
    @autoreleasepool {
        // One at a time, so that a refusal of one does not leave out the next.
        @try { [ears.engine stop]; } @catch (id thrown) {}
        @try { [ears.engine.inputNode removeTapOnBus:0]; } @catch (id thrown) {}
        // The engine goes with it, which closes the microphone whatever was thrown above.
        ears.engine = nil;
        @try { [ears.request endAudio]; } @catch (id thrown) {}
        if (cancel) {
            @try { [ears.task cancel]; } @catch (id thrown) {}
        }
    }
}

void tervin_dictation_free(void *handle) {
    CFBridgingRelease(handle);
}

bool tervin_dictation_running(void *handle) {
    return ((__bridge TervinEars *)handle).engine.running;
}

/// Open the microphone, or NULL with the reason in `why`.
void *tervin_dictation_open(SFSpeechRecognizer *recogniser, SFSpeechAudioBufferRecognitionRequest *request,
                            void (^heard)(SFSpeechRecognitionResult *, NSError *), char *why, size_t room) {
    @autoreleasepool {
        TervinEars *ears = [TervinEars new];
        ears.recogniser = recogniser;
        ears.request = request;
        @try {
            // Before the engine: a request macOS will not take opens nothing.
            ears.task = [recogniser recognitionTaskWithRequest:request resultHandler:heard];
            ears.engine = [NSClassFromString(@"AVAudioEngine") new];
            AVAudioInputNode *input = ears.engine.inputNode;
            AVAudioFormat *hardware = [input inputFormatForBus:0];
            if (hardware.sampleRate <= 0 || hardware.channelCount == 0) {
                say(why, room, @"macOS found no microphone on this Mac.");
            } else {
                // No format: the node's own, which cannot differ from the hardware's by the next line.
                [input installTapOnBus:0
                            bufferSize:2048
                                format:nil
                                 block:^(AVAudioPCMBuffer *sound, AVAudioTime *_) {
                                   @try { [request appendAudioPCMBuffer:sound]; } @catch (id thrown) {}
                                 }];
                [ears.engine prepare];
                NSError *error = nil;
                if ([ears.engine startAndReturnError:&error]) {
                    return (void *)CFBridgingRetain(ears);
                }
                say(why, room, [@"macOS did not open the microphone: " stringByAppendingString:error.localizedDescription ?: @"no reason"]);
            }
        } @catch (NSException *thrown) {
            say(why, room, [@"macOS did not open the microphone: " stringByAppendingString:thrown.reason ?: thrown.name]);
        }
        tervin_dictation_shut((__bridge void *)ears, true);
        return NULL;
    }
}
