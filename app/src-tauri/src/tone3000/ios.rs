//! TONE3000's pages in a Safari sheet inside the app (iPad and iPhone).
//!
//! `SFSafariViewController` is Apple's in-app browser: it is a real browser to the site (so "sign in with" providers
//! that refuse embedded web views work), the app never sees what is typed, and the app stays in front, so its loopback
//! listener is running when the sign-in redirects to it.

use super::SIGN_IN_WAIT_FOR_SHEET;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, NSObject};
use objc2::{define_class, msg_send, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_foundation::{NSString, NSURL};
use objc2_ui_kit::{UIModalPresentationStyle, UIViewController};
use std::cell::RefCell;
use std::ffi::c_void;
use std::ptr::NonNull;
use std::sync::mpsc;
use tauri::{AppHandle, Manager, Runtime};

extern "C" {
    fn dlopen(path: *const std::ffi::c_char, mode: i32) -> *mut c_void;
}
const RTLD_LAZY: i32 = 1;

struct Ivars {
    on_done: Box<dyn Fn()>,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class does not implement Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Ivars]
    struct SheetDelegate;

    impl SheetDelegate {
        /// Done was tapped (not called when the app closes the sheet itself).
        #[unsafe(method(safariViewControllerDidFinish:))]
        fn did_finish(&self, _sheet: &UIViewController) {
            (self.ivars().on_done)();
        }
    }
);

impl SheetDelegate {
    fn new(mtm: MainThreadMarker, on_done: Box<dyn Fn()>) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Ivars { on_done });
        // SAFETY: NSObject's plain initialiser.
        // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
        unsafe { msg_send![super(this), init] }
    }
}

thread_local! {
    /// The last sheet shown, with its delegate (the sheet holds that weakly). Main thread only. Kept after Done, so the
    /// delegate is never freed inside its own callback; closing a sheet that is already gone does nothing.
    static SHEET: RefCell<Option<(Retained<UIViewController>, Retained<SheetDelegate>)>> =
        const { RefCell::new(None) };
}

/// The class lives in SafariServices, which the Xcode project does not link, so the framework is loaded here.
fn safari_class() -> Option<&'static AnyClass> {
    // SAFETY: a system framework path, loaded lazily; the handle is kept for the life of the app.
    // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
    unsafe {
        dlopen(
            c"/System/Library/Frameworks/SafariServices.framework/SafariServices".as_ptr(),
            RTLD_LAZY,
        )
    };
    AnyClass::get(c"SFSafariViewController")
}

/// Show `url` (http or https) in a sheet over the app. `on_done` runs when the user taps Done. Blocks until the sheet
/// has been presented, so do not call it on the main thread.
pub(super) fn open<R: Runtime>(
    app: &AppHandle<R>,
    url: &str,
    on_done: impl Fn() + Send + 'static,
) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or("The app window is not ready.")?;
    let url = url.to_string();
    let (tx, rx) = mpsc::channel();
    window
        .with_webview(move |w| {
            let _ = tx.send(present(w.view_controller(), &url, Box::new(on_done)));
        })
        .map_err(|e| e.to_string())?;
    rx.recv_timeout(SIGN_IN_WAIT_FOR_SHEET)
        .map_err(|_| "Could not open the TONE3000 page.".to_string())?
}

/// Close the sheet, if one is up.
pub(super) fn close<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.run_on_main_thread(dismiss);
}

fn dismiss() {
    if let Some((sheet, _delegate)) = SHEET.with_borrow_mut(Option::take) {
        // Not animated, so that a sign-in started right after this one can present its own sheet.
        sheet.dismissViewControllerAnimated_completion(false, None);
    }
}

fn present(host: *mut c_void, url: &str, on_done: Box<dyn Fn()>) -> Result<(), String> {
    let mtm = MainThreadMarker::new().ok_or("Not on the main thread.")?;
    let class = safari_class().ok_or("This device cannot show web pages in the app.")?;
    let host =
        NonNull::new(host.cast::<UIViewController>()).ok_or("The app window is not ready.")?;
    // SFSafariViewController raises an exception for any other scheme.
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Bad sign-in address.".into());
    }
    let url = NSURL::URLWithString(&NSString::from_str(url)).ok_or("Bad sign-in address.")?;
    dismiss();
    // SAFETY: tauri hands over the window's live root view controller, used only on the main thread.
    let mut top: Retained<UIViewController> =
        // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
        unsafe { Retained::retain(host.as_ptr()) }.expect("non-null view controller");
    while let Some(next) = top.presentedViewController() {
        top = next;
    }
    let delegate = SheetDelegate::new(mtm, on_done);
    // SAFETY: SFSafariViewController is a UIViewController subclass; `initWithURL:` takes an http(s) URL (checked
    // above), and `delegate` is a weak property whose methods are all optional.
    // nosemgrep: rust.lang.security.unsafe-usage.unsafe-usage (reviewed Apple FFI; SAFETY above)
    let sheet: Retained<UIViewController> = unsafe {
        let raw: Allocated<UIViewController> = msg_send![class, alloc];
        let sheet: Retained<UIViewController> = msg_send![raw, initWithURL: &*url];
        let _: () = msg_send![&sheet, setDelegate: &*delegate];
        sheet
    };
    sheet.setModalPresentationStyle(UIModalPresentationStyle::PageSheet);
    // Only Done closes it, so the app always hears that it closed (a swipe down would not tell us).
    sheet.setModalInPresentation(true);
    top.presentViewController_animated_completion(&sheet, true, None);
    SHEET.set(Some((sheet, delegate)));
    Ok(())
}
