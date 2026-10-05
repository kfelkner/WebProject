import {
  Component,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  ViewChild,
} from '@angular/core';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';

@Component({
  imports: [ReactiveFormsModule],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent implements OnDestroy {
  private readonly service = inject(TrackService);

  @ViewChild('audioInput') private audioInput?: ElementRef<HTMLInputElement>;
  @ViewChild('coverInput') private coverInput?: ElementRef<HTMLInputElement>;

  readonly tracks = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly uploading = signal(false);
  readonly uploadProgress = signal(0);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');
  readonly audioUrl = signal('');
  readonly currentTrack = signal<Track | null>(null);
  readonly audioLoading = signal(false);
  readonly audioError = signal('');
  readonly deletingTrackId = signal<string | null>(null);
  readonly deleteSuccess = signal('');
  readonly title = new FormControl('', { nonNullable: true });
  readonly filterTitle = new FormControl('', { nonNullable: true });
  file?: File;
  coverFile?: File;
  readonly coverUrls = signal<Record<string, string>>({});

  private playbackRequest = 0;
  private coverLoadRequest = 0;
  private readonly maxFileSize = 25 * 1024 * 1024;
  private readonly maxCoverSize = 5 * 1024 * 1024;
  private readonly allowedAudioTypes = new Set([
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/mp4',
    'audio/x-m4a',
  ]);
  private readonly allowedCoverTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
  ]);

  constructor() {
    this.load();
  }

  choose(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');
    console.debug('[TracksPage] Fichier sélectionné', this.file?.name);
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.service.list(this.page(), 5, this.filterTitle.value.trim()).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.loadCovers(response.items);
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Chargement impossible', error.status);
        this.error.set(this.httpErrorMessage(error, 'Unable to load your tracks.'));
        this.loading.set(false);
      },
    });
  }

  chooseCover(event: Event): void {
    this.coverFile = (event.target as HTMLInputElement).files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');
  }

  private loadCovers(tracks: Track[]): void {
    const requestId = ++this.coverLoadRequest;
    for (const url of Object.values(this.coverUrls())) {
      URL.revokeObjectURL(url);
    }
    this.coverUrls.set({});

    for (const track of tracks) {
      if (!track.hasCover) {
        continue;
      }

      this.service.cover(track.id).subscribe({
        next: (blob) => {
          if (requestId !== this.coverLoadRequest) {
            return;
          }

          this.coverUrls.update((urls) => ({
            ...urls,
            [track.id]: URL.createObjectURL(blob),
          }));
        },
        error: (error: HttpErrorResponse) => {
          console.error('[TracksPage] Couverture impossible', error.status);
        },
      });
    }
  }

  applyTitleFilter(): void {
    if (this.loading()) {
      return;
    }

    this.page.set(1);
    this.load();
  }

  clearTitleFilter(): void {
    if (!this.filterTitle.value) {
      return;
    }

    this.filterTitle.setValue('');
    this.applyTitleFilter();
  }

  deleteTrack(track: Track): void {
    if (
      this.deletingTrackId() ||
      !window.confirm(`Delete "${track.title}"? This cannot be undone.`)
    ) {
      return;
    }

    this.error.set('');
    this.deleteSuccess.set('');
    this.deletingTrackId.set(track.id);

    this.service.delete(track.id).subscribe({
      next: () => {
        console.debug('[TracksPage] Piste supprimée', track.id);
        if (this.currentTrack()?.id === track.id) {
          this.playbackRequest++;
          const url = this.audioUrl();
          if (url) URL.revokeObjectURL(url);
          this.audioUrl.set('');
          this.currentTrack.set(null);
          this.audioError.set('');
          this.audioLoading.set(false);
        }

        if (this.tracks().length === 1 && this.page() > 1) {
          this.page.update((page) => page - 1);
        }

        this.deleteSuccess.set('Track deleted successfully.');
        this.deletingTrackId.set(null);
        this.load();
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Suppression impossible', error.status);
        this.error.set(
          this.httpErrorMessage(error, 'Unable to delete this track.'),
        );
        this.deletingTrackId.set(null);
      },
    });
  }

  go(targetPage: number): void {
    if (
      targetPage < 1 ||
      targetPage > this.pages() ||
      targetPage === this.page() ||
      this.loading()
    ) {
      return;
    }

    this.page.set(targetPage);
    this.load();
  }

  upload(): void {
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (this.uploading()) {
      return;
    }

    const file = this.file;
    if (!file) {
      this.uploadError.set('Veuillez sélectionner un fichier audio.');
      return;
    }

    if (file.size > this.maxFileSize) {
      this.uploadError.set('Le fichier doit faire au maximum 25 Mo.');
      return;
    }

    if (!this.allowedAudioTypes.has(file.type)) {
      this.uploadError.set('Ce format audio n’est pas accepté.');
      return;
    }

    const cover = this.coverFile;
    if (cover && cover.size > this.maxCoverSize) {
      this.uploadError.set('L’image doit faire au maximum 5 Mo.');
      return;
    }

    if (cover && !this.allowedCoverTypes.has(cover.type)) {
      this.uploadError.set('Ce format d’image n’est pas accepté.');
      return;
    }

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.service.upload(file, this.title.value || file.name, cover).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          if (event.total) {
            this.uploadProgress.set(
              Math.round((event.loaded / event.total) * 100),
            );
          }
          return;
        }

        if (event.type === HttpEventType.Response && event.body) {
          const track = event.body;
          console.debug('[TracksPage] Piste envoyée', track.id);
          this.title.setValue('');
          this.file = undefined;
          this.coverFile = undefined;
          if (this.audioInput) {
            this.audioInput.nativeElement.value = '';
          }
          if (this.coverInput) {
            this.coverInput.nativeElement.value = '';
          }
          this.uploadProgress.set(100);
          this.uploadSuccess.set('Piste envoyée avec succès.');
          this.page.set(1);
          this.uploading.set(false);
          this.load();
        }
      },
      error: (error: HttpErrorResponse) => {
        console.error('[TracksPage] Envoi impossible', error.status);
        this.uploadError.set(
          this.httpErrorMessage(error, 'Impossible d’envoyer la piste.'),
        );
        this.uploadProgress.set(0);
        this.uploading.set(false);
      },
    });
  }

  play(track: Track): void {
    const requestId = ++this.playbackRequest;
    this.audioLoading.set(true);
    this.audioError.set('');

    this.service.audio(track.id).subscribe({
      next: (blob) => {
        if (requestId !== this.playbackRequest) {
          return;
        }

        console.debug('[TracksPage] Audio chargé', track.id);
        const previousUrl = this.audioUrl();
        if (previousUrl) URL.revokeObjectURL(previousUrl);
        this.currentTrack.set(track);
        this.audioUrl.set(URL.createObjectURL(blob));
        this.audioLoading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        if (requestId !== this.playbackRequest) {
          return;
        }

        console.error('[TracksPage] Lecture impossible', error.status);
        this.audioError.set(
          this.httpErrorMessage(error, 'Impossible de charger cet audio.'),
        );
        this.audioLoading.set(false);
      },
    });
  }

  onAudioError(): void {
    this.audioError.set('Le navigateur ne peut pas lire cet audio.');
  }

  private httpErrorMessage(
    error: HttpErrorResponse,
    fallback: string,
  ): string {
    if (error.status === 401) {
      return 'Your session has expired. Please sign in again.';
    }

    if (error.status === 403) {
      return 'You are not allowed to modify this track.';
    }

    if (error.status === 404) {
      return 'This track no longer exists. Refresh the list.';
    }

    return error.error?.message || fallback;
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) {
      return `${bytes} B`;
    }

    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let unitIndex = 0;

    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex++;
    }

    return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
  }

  formatDate(date: string): string {
    return new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(date));
  }

  ngOnDestroy(): void {
    this.playbackRequest++;
    const url = this.audioUrl();
    if (url) URL.revokeObjectURL(url);
    for (const coverUrl of Object.values(this.coverUrls())) {
      URL.revokeObjectURL(coverUrl);
    }
  }
}
