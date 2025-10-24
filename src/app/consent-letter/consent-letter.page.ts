// consent-letter.page.ts
import { Component, OnInit, inject } from '@angular/core';
import {
  Firestore,
  collection,
  collectionData,
  query,
  orderBy,
  where,
  getDocs,
} from '@angular/fire/firestore';
import { Observable, combineLatest, of, from } from 'rxjs';
import { catchError, map, startWith, switchMap } from 'rxjs/operators';

type ConsentLetterDoc = {
  id?: string;
  parentName?: string;
  uid?: string;
  letter?: string;
  createdAt?: any;
  dateIssued?: any;
  validUntil?: any;
  emergencyFetcher?: boolean;
  oneTimeFetcher?: boolean;
  signature?: string;
};

type ConsentLetterView = ConsentLetterDoc & {
  familyName?: string;
  familyDocId?: string;
};

@Component({
  selector: 'app-consent-letter',
  templateUrl: './consent-letter.page.html',
  styleUrls: ['./consent-letter.page.scss'],
  standalone: false,
})
export class ConsentLetterPage implements OnInit {
  private firestore = inject(Firestore);

  letters$!: Observable<ConsentLetterView[]>;
  loading = true;
  errorMsg: string | null = null;

  /** simple cache so we don't re-query the same uid repeatedly */
  private familyCache = new Map<string, { name: string; id?: string }>();

  ngOnInit() {
    this.loadLetters();
  }

  private stream(col: string): Observable<ConsentLetterDoc[]> {
    const ref = collection(this.firestore, col);
    const qRef = query(ref, orderBy('createdAt', 'desc'));
    return (collectionData(qRef, { idField: 'id' }) as Observable<ConsentLetterDoc[]>)
      .pipe(catchError(() => of([])));
  }

  private loadLetters() {
    const primary$ = this.stream('Consent Letters');   // exact collection name
    const alt1$    = this.stream('ConsentLetters');    // optional fallback
    const alt2$    = this.stream('Consent_Letters');   // optional fallback

    const base$ = combineLatest([primary$, alt1$, alt2$]).pipe(
      map(([a, b, c]) => [...a, ...b, ...c]),
      startWith([] as ConsentLetterDoc[]),
      catchError((err) => {
        this.errorMsg = (err && err.message) || 'Failed to load consent letters.';
        return of([] as ConsentLetterDoc[]);
      })
    );

    // Enrich each letter with Family Name by matching uid in "List Of Families"
    this.letters$ = base$.pipe(
      switchMap((letters) => from(this.enrichWithFamilies(letters)))
    );

    this.letters$.subscribe({
      next: () => (this.loading = false),
      error: () => (this.loading = false),
    });
  }

  private async enrichWithFamilies(
    letters: ConsentLetterDoc[]
  ): Promise<ConsentLetterView[]> {
    const uniqueUids = Array.from(new Set(letters.map(l => l.uid).filter(Boolean) as string[]));
    await Promise.all(uniqueUids.map(uid => this.ensureFamilyInCache(uid)));
    return letters.map(l => {
      const cached = l.uid ? this.familyCache.get(l.uid) : undefined;
      return { ...l, familyName: cached?.name, familyDocId: cached?.id };
    });
  }

  /**
   * Look up family in **List Of Families** where field "uid" == letter.uid,
   * then read the exact field **"Family Name"**.
   */
  private async ensureFamilyInCache(uid: string): Promise<void> {
    if (!uid || this.familyCache.has(uid)) return;

    try {
      const familiesRef = collection(this.firestore, 'List Of Families');
      const qRef = query(familiesRef, where('uid', '==', uid));
      const snap = await getDocs(qRef);

      if (!snap.empty) {
        const docSnap = snap.docs[0];
        const data = docSnap.data() as any;
        // Field has a space in the key — access via bracket notation:
        const name =
          data?.['Family Name'] ??
          data?.familyName ??
          data?.FamilyName ??
          'Unknown family';
        this.familyCache.set(uid, { name, id: docSnap.id });
        return;
      }
    } catch {
      // ignore and set placeholder below
    }

    this.familyCache.set(uid, { name: 'Unknown family' });
  }

  trackById = (_: number, d: ConsentLetterView) => d.id;

  shortUid(uid?: string) {
    return uid ? `${uid.slice(0, 6)}…${uid.slice(-4)}` : '';
  }

  fmtDate(d: any) {
    if (!d) return '—';
    if (typeof d === 'object' && 'seconds' in d) {
      const date = new Date(d.seconds * 1000);
      return date.toLocaleString();
    }
    return String(d);
  }
}
