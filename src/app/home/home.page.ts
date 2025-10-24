import { Component, OnInit, inject } from '@angular/core';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith } from 'rxjs/operators';

type DashboardStats = {
  totalUsers: number;
  totalFamilies: number;
  totalSchedules: number;
  totalAlerts: number;
  totalConsentLetters: number;
  pendingJoinRequests: number;
  recentAlerts: any[];
  recentSchedules: any[];
  recentUsers: any[];
};

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  standalone: false,
})
export class HomePage implements OnInit {
  private firestore = inject(Firestore);

  loading = true;
  errorMsg = '';
  stats$: Observable<DashboardStats>;

  constructor() {
    this.stats$ = of({
      totalUsers: 0,
      totalFamilies: 0,
      totalSchedules: 0,
      totalAlerts: 0,
      totalConsentLetters: 0,
      pendingJoinRequests: 0,
      recentAlerts: [],
      recentSchedules: [],
      recentUsers: []
    });
  }

  ngOnInit() {
    this.loadDashboardData();
  }

  private loadDashboardData() {
    // Load data from all collections
    const users1$ = collectionData(collection(this.firestore, 'Registerd'), { idField: 'id' }).pipe(catchError(() => of([])));
    const users2$ = collectionData(collection(this.firestore, 'Registered'), { idField: 'id' }).pipe(catchError(() => of([])));
    const families$ = collectionData(collection(this.firestore, 'List Of Families'), { idField: 'id' }).pipe(catchError(() => of([])));
    const schedules$ = collectionData(collection(this.firestore, 'Schedules'), { idField: 'id' }).pipe(catchError(() => of([])));
    const alerts$ = collectionData(collection(this.firestore, 'Panic Alert'), { idField: 'id' }).pipe(catchError(() => of([])));
    const consent$ = collectionData(collection(this.firestore, 'Consent Letters'), { idField: 'id' }).pipe(catchError(() => of([])));
    const joinRequests$ = collectionData(collection(this.firestore, 'Join Requests'), { idField: 'id' }).pipe(catchError(() => of([])));

    this.stats$ = combineLatest([
      users1$, users2$, families$, schedules$, alerts$, consent$, joinRequests$
    ]).pipe(
      map(([users1, users2, families, schedules, alerts, consent, joinRequests]) => {
        // Merge users and deduplicate
        const allUsers = [...users1, ...users2];
        const uniqueUsers = this.deduplicateUsers(allUsers);

        // Count pending join requests
        const pendingRequests = joinRequests.filter((req: any) =>
          (req.status || '').toLowerCase() === 'pending'
        );

        // Enrich schedules with family names
        const enrichedSchedules = this.enrichSchedulesWithFamilyNames(schedules, families);

        // Get recent items (last 5)
        const recentAlerts = alerts
          .sort((a: any, b: any) => this.getTimestamp(b) - this.getTimestamp(a))
          .slice(0, 5);

        const recentSchedules = enrichedSchedules
          .sort((a: any, b: any) => this.getTimestamp(b) - this.getTimestamp(a))
          .slice(0, 5);

        const recentUsers = uniqueUsers
          .sort((a: any, b: any) => this.getTimestamp(b) - this.getTimestamp(a))
          .slice(0, 5);

        return {
          totalUsers: uniqueUsers.length,
          totalFamilies: families.length,
          totalSchedules: schedules.length,
          totalAlerts: alerts.length,
          totalConsentLetters: consent.length,
          pendingJoinRequests: pendingRequests.length,
          recentAlerts,
          recentSchedules,
          recentUsers
        };
      }),
      startWith({
        totalUsers: 0,
        totalFamilies: 0,
        totalSchedules: 0,
        totalAlerts: 0,
        totalConsentLetters: 0,
        pendingJoinRequests: 0,
        recentAlerts: [],
        recentSchedules: [],
        recentUsers: []
      }),
      catchError((err) => {
        this.errorMsg = err?.message || 'Failed to load dashboard data.';
        this.loading = false;
        return of({
          totalUsers: 0,
          totalFamilies: 0,
          totalSchedules: 0,
          totalAlerts: 0,
          totalConsentLetters: 0,
          pendingJoinRequests: 0,
          recentAlerts: [],
          recentSchedules: [],
          recentUsers: []
        });
      })
    );

    this.stats$.subscribe({
      next: () => (this.loading = false),
      error: () => (this.loading = false),
    });
  }

  private deduplicateUsers(users: any[]): any[] {
    const seen = new Set<string>();
    return users.filter(user => {
      const key = user.uid || user.email || user.id;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private getTimestamp(item: any): number {
    const timeField = item.createdAt || item.alertTime || item.timestamp || item.created;
    if (!timeField) return 0;

    if (timeField.toDate) {
      return timeField.toDate().getTime();
    }

    return new Date(timeField).getTime() || 0;
  }

  formatTime(item: any): string {
    const timestamp = this.getTimestamp(item);
    if (!timestamp) return '';

    const date = new Date(timestamp);

    // Format like "9/29/2025, 5:39:25 PM" to match the reference
    const options: Intl.DateTimeFormatOptions = {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    };

    return date.toLocaleString('en-US', options);
  }

  getScheduleFamilyName(schedule: any): string {
    if (!schedule) return 'Family';

    // Use enriched family name if available
    if (schedule.enrichedFamilyName && typeof schedule.enrichedFamilyName === 'string') {
      const name = schedule.enrichedFamilyName.trim();
      // Remove duplicates by splitting on common separators and taking the first unique part
      const parts = name.split(/[•·\-\s]+/).filter(Boolean);
      return parts[0] || 'Family';
    }

    if (schedule.familyName && typeof schedule.familyName === 'string') {
      const name = schedule.familyName.trim();
      // Remove duplicates by splitting on common separators and taking the first unique part
      const parts = name.split(/[•·\-\s]+/).filter(Boolean);
      return parts[0] || 'Family';
    }

    const extracted = this.pickLoose(schedule, 'Family Name', 'familyName', 'Family');
    if (extracted) {
      // Remove duplicates by splitting on common separators and taking the first unique part
      const parts = extracted.split(/[•·\-\s]+/).filter(Boolean);
      return parts[0] || 'Family';
    }

    return 'Family';
  }

  getFullScheduleInfo(schedule: any): string {
    if (!schedule) return 'Schedule';

    // Use the exact same logic as schedules page
    const familyName = this.pickLoose(schedule, 'Family Name', 'familyName', 'Family') || 'Unknown Family';
    const date = this.pickLoose(schedule, 'Date', 'date') || '';
    const day = this.pickLoose(schedule, 'Days', 'day') || '';
    const time = this.pickLoose(schedule, 'Time', 'time') || '';

    // Build the exact same format as schedules page: "familyName • date(day) • time"
    let result = familyName;

    if (date) {
      result += ` • ${date}`;
    }

    if (day) {
      result += `(${day})`;
    }

    if (time) {
      result += ` • ${time}`;
    }

    return result;
  }

  getScheduleDateTime(schedule: any): string {
    if (!schedule) return '';

    let rawDate = this.pickLoose(schedule, 'Date', 'date') || '';
    let rawTime = this.pickLoose(schedule, 'Time', 'time') || '';

    // Clean up duplicated date values (e.g., "2025-10-07 • 2025-10-07(Tuesday) • 2025-10-07")
    if (rawDate) {
      const dateParts = rawDate.split(/[•·\-\s]+/).filter(Boolean);
      // Take the first non-empty part that looks like a date
      rawDate = dateParts.find((part: string) => part.includes('-') || part.includes('/') || part.match(/\d{4}/)) || dateParts[0] || '';
    }

    // Clean up duplicated time values (e.g., "00:00 • 00:00 • 00:00")
    if (rawTime) {
      const timeParts = rawTime.split(/[•·\-\s]+/).filter(Boolean);
      // Take the first part that looks like time (contains colon)
      rawTime = timeParts.find((part: string) => part.includes(':')) || timeParts[0] || '';
    }

    // Build the parts array for the format: "2025-10-07(Tuesday) • 00:00"
    const parts = [];

    if (rawDate) {
      // Try to parse and format the date to include day of week
      try {
        const dateObj = new Date(rawDate);
        if (!isNaN(dateObj.getTime())) {
          const options: Intl.DateTimeFormatOptions = {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            weekday: 'long'
          };
          const formatted = dateObj.toLocaleDateString('en-US', options);
          const [weekday, month, day, year] = formatted.split(/[,\s\/]+/).filter(Boolean);
          const formattedDate = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}(${weekday})`;
          parts.push(formattedDate);
        } else {
          // If date parsing fails, use the cleaned raw date
          parts.push(rawDate);
        }
      } catch {
        // If any error occurs, use the cleaned raw date
        parts.push(rawDate);
      }
    }

    if (rawTime) {
      parts.push(rawTime);
    }

    return parts.join(' • ');
  }

  getUserName(user: any): string {
    return user.fullName || user.name || user.email || 'User';
  }

  getUserAvatar(user: any): string {
    return user.profilePicture || user.photoURL || user.photoUrl || user.avatar || user.image || user.picture || '';
  }

  getAlertType(alert: any): string {
    return alert.emergencyType || alert.type || 'Alert';
  }

  getScheduleInfo(schedule: any): string {
    if (!schedule) return 'Schedule';

    try {
      // Use enriched family name if available, otherwise extract from raw data
      let family = '';

      if (schedule.enrichedFamilyName && typeof schedule.enrichedFamilyName === 'string') {
        family = schedule.enrichedFamilyName.trim();
      } else if (schedule.familyName && typeof schedule.familyName === 'string') {
        family = schedule.familyName.trim();
      } else {
        const extracted = this.pickLoose(schedule, 'Family Name', 'familyName', 'Family');
        if (extracted) family = extracted;
      }

      const date = this.pickLoose(schedule, 'Date', 'date') || '';
      const time = this.pickLoose(schedule, 'Time', 'time') || '';

      // Build the display string
      const parts = [];
      if (family) parts.push(family);
      if (date) parts.push(date);
      if (time) parts.push(time);

      return parts.length > 0 ? parts.join(' • ') : 'Schedule';
    } catch (error) {
      console.warn('Error processing schedule info:', error, schedule);
      return 'Schedule';
    }
  }

  refreshDashboard() {
    this.loading = true;
    this.errorMsg = '';
    this.loadDashboardData();
  }

  // Helper methods from schedules page for consistency
  private first(...vals: any[]): string {
    for (const v of vals) {
      const s = (v ?? '').toString().trim();
      if (s) return s;
    }
    return '';
  }

  private normKey(k: string): string {
    return (k || '').toLowerCase().replace(/[\u00a0\s._-]+/g, '');
  }

  private norm(s?: string) {
    return (s || '').trim().toLowerCase();
  }

  // Helper method to pick values from objects with flexible field names (same as schedules page)
  private pickLoose(obj: any, ...cands: string[]): any {
    const direct = this.first(...cands.map(k => obj?.[k]));
    if (direct) return direct;

    // Fallback: scan all keys for a normalized match
    const wantKeys = cands.map(c => this.normKey(c));
    for (const [k, v] of Object.entries(obj || {})) {
      if (wantKeys.includes(this.normKey(k))) {
        const s = this.first(v);
        if (s) return s;
      }
    }
    return '';
  }

  private enrichSchedulesWithFamilyNames(schedules: any[], families: any[]): any[] {
    // Create a family lookup map
    const familyMap = new Map<string, string>();

    for (const family of families) {
      const familyName = this.pickLoose(family, 'Family Name', 'familyName', 'Family');
      if (familyName && typeof familyName === 'string' && familyName.trim()) {
        // Store with normalized key for matching
        const normalizedName = String(familyName).toLowerCase().trim();
        familyMap.set(normalizedName, familyName);
      }
    }

    // Enrich schedules with proper family names
    return schedules.map(schedule => {
      const rawFamilyName = this.pickLoose(schedule, 'Family Name', 'familyName', 'Family');

      if (rawFamilyName && typeof rawFamilyName === 'string' && rawFamilyName.trim()) {
        const normalizedRaw = String(rawFamilyName).toLowerCase().trim();
        const properFamilyName = familyMap.get(normalizedRaw) || rawFamilyName;

        return {
          ...schedule,
          familyName: properFamilyName,
          enrichedFamilyName: properFamilyName
        };
      }

      // Don't add "Unknown" - just return the schedule as-is
      return {
        ...schedule,
        familyName: '',
        enrichedFamilyName: ''
      };
    });
  }
}
