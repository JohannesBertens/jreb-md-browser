use reader_core::{Catalog, Document, Results, Workspace};
use std::{
    io,
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread,
};

pub enum Job {
    Read(String),
    Refresh(String),
    Search(String),
    Backlinks(String),
    Stop,
}
pub enum Answer {
    Page(Option<Box<(Document, crate::media::Media)>>),
    Matches(Results),
}
pub struct Reply {
    pub generation: u64,
    pub catalog: Arc<Catalog>,
    pub result: io::Result<Answer>,
}
#[derive(Default)]
struct Queue {
    pending: Mutex<Option<(u64, Job)>>,
    wake: Condvar,
    generation: AtomicU64,
}
pub struct Worker {
    queue: Arc<Queue>,
    pub replies: mpsc::Receiver<Reply>,
}
impl Worker {
    pub fn start(ws: Arc<Workspace>) -> Self {
        let queue = Arc::new(Queue::default());
        let (tx, replies) = mpsc::channel();
        let shared = queue.clone();
        thread::spawn(move || {
            loop {
                let (generation, job) = {
                    let next = shared.pending.lock().unwrap();
                    shared
                        .wake
                        .wait_while(next, |v| v.is_none())
                        .unwrap()
                        .take()
                        .unwrap()
                };
                let stale = || shared.generation.load(Ordering::Acquire) != generation;
                let refreshing = matches!(job, Job::Refresh(_));
                let result = match job {
                    Job::Stop => break,
                    Job::Read(path) | Job::Refresh(path) => ws.refresh().and_then(|cat| {
                        let file = if path.is_empty() || (refreshing && !cat.contains(&path)) {
                            cat.initial.as_ref()
                        } else {
                            Some(&path)
                        };
                        file.map(|file| ws.document(&cat, file))
                            .transpose()
                            .map(|page| {
                                Answer::Page(page.map(|doc| {
                                    let media = crate::media::Media::load(&ws, &doc);
                                    Box::new((doc, media))
                                }))
                            })
                    }),
                    Job::Search(term) => ws.search_until(&term, None, stale).map(Answer::Matches),
                    Job::Backlinks(path) => {
                        ws.search_until("", Some(&path), stale).map(Answer::Matches)
                    }
                };
                if !stale()
                    && tx
                        .send(Reply {
                            generation,
                            catalog: ws.catalog(),
                            result,
                        })
                        .is_err()
                {
                    break;
                }
            }
        });
        Self { queue, replies }
    }
    pub fn submit(&self, job: Job) {
        let id = self.queue.generation.fetch_add(1, Ordering::AcqRel) + 1;
        *self.queue.pending.lock().unwrap() = Some((id, job));
        self.queue.wake.notify_one();
    }
    pub fn current(&self, id: u64) -> bool {
        self.queue.generation.load(Ordering::Acquire) == id
    }
    pub fn cancel(&self) {
        self.queue.generation.fetch_add(1, Ordering::AcqRel);
    }
}
impl Drop for Worker {
    fn drop(&mut self) {
        self.submit(Job::Stop)
    }
}
